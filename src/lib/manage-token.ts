/**
 * 管理 token 读取（架构 6.2、8.1）：
 * 优先 `location.hash`（fragment 不上送服务端），其次 sessionStorage。
 * 读取后立即清理地址栏 fragment，避免被截图或复制传播。
 */

import { manageStorageKey } from './constants';

export function readManageToken(id: string): string | null {
  if (typeof window === 'undefined') return null;

  const hash = window.location.hash;
  if (hash.startsWith('#t=')) {
    const token = decodeURIComponent(hash.slice(3));
    if (token) {
      try {
        window.sessionStorage.setItem(manageStorageKey(id), token);
      } catch {
        // 隐私模式可能不可写，本次访问仍可用
      }
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
      return token;
    }
  }

  try {
    return window.sessionStorage.getItem(manageStorageKey(id));
  } catch {
    return null;
  }
}

export function clearManageToken(id: string): void {
  try {
    window.sessionStorage.removeItem(manageStorageKey(id));
  } catch {
    // 忽略
  }
}
