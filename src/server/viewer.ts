/**
 * 参与者视角状态：读取并验签 vs_done_{slug} Cookie（架构 5.6）。
 * 仅用于判定"是否已提交 / 能否看结果"，不记录任何身份信息。
 */

import { cookies } from 'next/headers';
import { doneCookieName } from '@/lib/constants';
import { parseDoneCookieValue } from './tokens';

/** 校验通过则返回该次提交 id，否则 null */
export async function readSubmittedSubmissionId(slug: string): Promise<string | null> {
  const store = await cookies();
  const raw = store.get(doneCookieName(slug))?.value;
  return parseDoneCookieValue(slug, raw);
}
