export interface PluginContextInfo {
  workspaceId: string;
  userId: string;
  userRole: string;
  pluginId: string;
  scopes: string[];
  locale: string;
}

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
  avatar?: string | null;
  text: string;
  childPageIds: string[];
  content?: unknown;
}

export interface PluginFileSummary {
  id: string;
  name: string;
  originalName?: string;
  subtype: string;
  mimeType: string;
  extension?: string;
  size: number;
}

export interface CreatedPageResponse {
  id: string;
  type: 'page' | 'folder';
  title: string;
  spaceId: string;
  spaceName: string;
  parentId: string;
  createdAt: string;
}

export interface UploadedFileResponse {
  id: string;
  name: string;
  originalName: string;
  parentId: string;
  spaceId: string;
  mimeType: string;
  subtype: string;
  extension: string;
  size: number;
  status: number;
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

  private headers(extra?: Record<string, string>): Record<string, string> {
    return {
      'x-colanode-plugin-token': this.token,
      accept: 'application/json',
      ...extra,
    };
  }

  async getContext(signal?: AbortSignal): Promise<PluginContextInfo | null> {
    const response = await this.fetchFn(`${this.baseUrl}/context`, {
      method: 'GET',
      headers: this.headers(),
      signal,
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as PluginContextInfo;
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
      throw new Error(`Failed to list accessible spaces (HTTP ${response.status}).`);
    }

    const data = (await response.json()) as { spaces?: PluginSpaceSummary[] };
    return Array.isArray(data.spaces) ? data.spaces : [];
  }

  async listAccessiblePages(options?: {
    maxPages?: number;
    spaceId?: string;
    signal?: AbortSignal;
  }): Promise<PluginPageSummary[]> {
    const maxPages = options?.maxPages ?? 200;
    const pages: PluginPageSummary[] = [];
    let cursor: string | null = null;

    while (pages.length < maxPages) {
      const limit = Math.min(200, maxPages - pages.length);
      const url = new URL(`${this.baseUrl}/pages`);
      url.searchParams.set('limit', String(limit));
      if (cursor) {
        url.searchParams.set('cursor', cursor);
      }
      if (options?.spaceId) {
        url.searchParams.set('spaceId', options.spaceId);
      }

      const response = await this.fetchFn(url.toString(), {
        method: 'GET',
        headers: this.headers(),
        signal: options?.signal,
      });

      if (!response.ok) {
        throw new Error(`Failed to list accessible pages (HTTP ${response.status}).`);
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
    options?: { includeRawBlocks?: boolean; signal?: AbortSignal }
  ): Promise<PluginPageDetail | null> {
    const query = options?.includeRawBlocks ? '?includeRawBlocks=1' : '';
    const response = await this.fetchFn(
      `${this.baseUrl}/pages/${encodeURIComponent(pageId)}${query}`,
      {
        method: 'GET',
        headers: this.headers(),
        signal: options?.signal,
      }
    );

    if (response.status === 404 || response.status === 403) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`Failed to fetch page ${pageId} (HTTP ${response.status}).`);
    }

    const data = (await response.json()) as PluginPageDetail & {
      page?: PluginPageDetail;
    };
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
        headers: { 'x-colanode-plugin-token': this.token },
        signal,
      }
    );
    if (!response.ok) {
      return null;
    }
    return Buffer.from(await response.arrayBuffer());
  }

  async createPage(
    payload: {
      parentId: string;
      title: string;
      type?: 'page' | 'folder';
      avatar?: string | null;
      text?: string;
      content?: unknown;
    },
    signal?: AbortSignal
  ): Promise<CreatedPageResponse> {
    const response = await this.fetchFn(`${this.baseUrl}/pages`, {
      method: 'POST',
      headers: this.headers({ 'content-type': 'application/json' }),
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      throw new Error(
        errBody.message || `Failed to create page (HTTP ${response.status}).`
      );
    }

    return (await response.json()) as CreatedPageResponse;
  }

  async createPageDocument(
    pageId: string,
    content: unknown,
    signal?: AbortSignal
  ): Promise<void> {
    const response = await this.fetchFn(
      `${this.baseUrl}/pages/${encodeURIComponent(pageId)}/document`,
      {
        method: 'POST',
        headers: this.headers({ 'content-type': 'application/json' }),
        body: JSON.stringify({ content }),
        signal,
      }
    );

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      throw new Error(
        errBody.message || `Failed to initialize page document (HTTP ${response.status}).`
      );
    }
  }

  async uploadFile(
    payload: {
      parentId: string;
      name: string;
      originalName?: string;
      mimeType: string;
      extension?: string;
      subtype?: string;
      dataBase64: string;
    },
    signal?: AbortSignal
  ): Promise<UploadedFileResponse> {
    const response = await this.fetchFn(`${this.baseUrl}/files`, {
      method: 'POST',
      headers: this.headers({ 'content-type': 'application/json' }),
      body: JSON.stringify(payload),
      signal,
    });

    if (!response.ok) {
      const errBody = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      throw new Error(
        errBody.message || `Failed to upload file (HTTP ${response.status}).`
      );
    }

    return (await response.json()) as UploadedFileResponse;
  }
}
