import axios from 'axios'
import { Capacitor, CapacitorHttp } from '@capacitor/core'

export interface HttpRequest {
  url: string
  method: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: unknown
  timeout?: number
  signal?: AbortSignal
}

export interface HttpResponse {
  data: unknown
  status: number
  headers: Record<string, string>
}

function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

function normalizeBody(
  body: unknown,
  contentType?: string,
): string | Record<string, unknown> | undefined {
  if (body === undefined || body === null) return undefined
  if (typeof body === 'string') return body
  if (contentType === 'application/x-www-form-urlencoded' && typeof body === 'object') {
    return Object.entries(body as Record<string, string>)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&')
  }
  return body as Record<string, unknown>
}

async function requestWithCapacitor(req: HttpRequest): Promise<HttpResponse> {
  const response = await CapacitorHttp.request({
    url: req.url,
    method: req.method,
    headers: { ...req.headers },
    data: normalizeBody(req.body, req.headers?.['Content-Type']),
    connectTimeout: req.timeout ?? 30000,
    readTimeout: req.timeout ?? 30000,
  })

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      `HTTP ${response.status}`,
    )
  }

  return {
    data: response.data,
    status: response.status,
    headers: response.headers as unknown as Record<string, string>,
  }
}

async function requestWithAxios(req: HttpRequest): Promise<HttpResponse> {
  const response = await axios({
    url: req.url,
    method: req.method,
    headers: req.headers,
    data: req.body,
    timeout: req.timeout ?? 30000,
    signal: req.signal,
  })

  return {
    data: response.data,
    status: response.status,
    headers: response.headers as Record<string, string>,
  }
}

export async function httpRequest(req: HttpRequest): Promise<HttpResponse> {
  const native = isCapacitorNative()

  try {
    if (native) {
      return await requestWithCapacitor(req)
    }
    return await requestWithAxios(req)
  } catch (err) {
    if (
      !native &&
      err instanceof Error &&
      (err.message?.includes('Network Error') ||
        err.message?.includes('CORS') ||
        err.message?.includes('Failed to fetch'))
    ) {
      throw new Error(
        `网络请求失败，可能由 CORS 限制引起（Web 开发模式）。建议使用 Capacitor 原生构建或配置代理。原始错误: ${err.message}`,
      )
    }

    if (err instanceof Error && err.message?.includes('timeout')) {
      throw new Error('请求超时，请检查网络连接。')
    }

    throw err
  }
}

export function serializeFormBody(data: Record<string, string>): string {
  return Object.entries(data)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
}
