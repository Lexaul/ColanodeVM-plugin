export interface PluginSpaceSummary {
  id: string;
  name: string;
  createdAt: string;
}

export interface PluginPageSummary {
  id: string;
  title: string;
  spaceId: string;
  spaceName?: string;
  parentId: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface PluginPageDetail extends PluginPageSummary {
  text: string;
  childPageIds: string[];
}

export interface PluginFileSummary {
  id: string;
  name: string;
  subtype: string;
  mimeType: string;
  size: number;
}

export class ColanodePluginClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: {
    apiUrl: string;
    token: string;
    fetchFn?: typeof fetch;
  }) {
    this.baseUrl = options.apiUrl.replace(/\/+$/, '');
    this.token = options.token;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      'x-colanode-plugin-token': this.token,
      accept: 'application/json',
    };
  }

  async listAccessibleSpaces(
    signal?: AbortSignal
  ): Promise<PluginSpaceSummary[]> {
    const response = await this.fetchFn(`${this.baseUrl}/spaces`, {
      method: 'GET',
      headers: this.headers(),
      signal,
    });

    if (response.status === 404 || response.status === 403) {
      return [];
    }

    if (!response.ok) {
      throw new Error(
        `Failed to list accessible spaces (HTTP ${response.status}).`
      );
    }

    const data = (await response.json()) as { spaces?: PluginSpaceSummary[] };
    return Array.isArray(data.spaces) ? data.spaces : [];
  }

  async listAccessiblePages(options?: {
    maxPages?: number;
    signal?: AbortSignal;
  }): Promise<PluginPageSummary[]> {
    const maxPages = options?.maxPages ?? 200;
    const pages: PluginPageSummary[] = [];
    let cursor: string | null = null;

    while (pages.length < maxPages) {
      const remaining = maxPages - pages.length;
      const limit = Math.min(100, remaining);
      const url = new URL(`${this.baseUrl}/pages`);
      url.searchParams.set('limit', String(limit));
      if (cursor) {
        url.searchParams.set('cursor', cursor);
      }

      const response = await this.fetchFn(url.toString(), {
        method: 'GET',
        headers: this.headers(),
        signal: options?.signal,
      });

      if (!response.ok) {
        throw new Error(
          `Failed to list accessible pages (HTTP ${response.status}).`
        );
      }

      const data = (await response.json()) as {
        pages?: PluginPageSummary[];
        nextCursor?: string | null;
      };
      const batch = Array.isArray(data.pages) ? data.pages : [];
      pages.push(...batch);

      if (!data.nextCursor || batch.length === 0) {
        break;
      }
      cursor = data.nextCursor;
    }

    return pages.slice(0, maxPages);
  }

  async getPage(
    pageId: string,
    signal?: AbortSignal
  ): Promise<PluginPageDetail | null> {
    const response = await this.fetchFn(
      `${this.baseUrl}/pages/${encodeURIComponent(pageId)}`,
      {
        method: 'GET',
        headers: this.headers(),
        signal,
      }
    );

    if (response.status === 404 || response.status === 403) {
      return null;
    }

    if (!response.ok) {
      throw new Error(`Failed to fetch page ${pageId} (HTTP ${response.status}).`);
    }

    const data = (await response.json()) as PluginPageDetail & { page?: PluginPageDetail };
    if (data && typeof data.id === 'string') {
      return data;
    }
    return data.page ?? null;
  }

  async listPageFiles(
    pageId: string,
    signal?: AbortSignal
  ): Promise<PluginFileSummary[]> {
    const response = await this.fetchFn(
      `${this.baseUrl}/pages/${encodeURIComponent(pageId)}/files`,
      {
        method: 'GET',
        headers: this.headers(),
        signal,
      }
    );

    if (response.status === 404 || response.status === 403) {
      return [];
    }

    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as { files?: PluginFileSummary[] };
    return Array.isArray(data.files) ? data.files : [];
  }

  async downloadFile(
    fileId: string,
    signal?: AbortSignal
  ): Promise<Buffer | null> {
    const response = await this.fetchFn(
      `${this.baseUrl}/files/${encodeURIComponent(fileId)}/content`,
      {
        method: 'GET',
        headers: {
          'x-colanode-plugin-token': this.token,
        },
        signal,
      }
    );

    if (response.status === 404 || response.status === 403) {
      return null;
    }

    if (!response.ok) {
      return null;
    }

    const arr = await response.arrayBuffer();
    return Buffer.from(arr);
  }
}
