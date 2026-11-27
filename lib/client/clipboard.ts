/** 写入剪贴板；调用方只关心是否成功，失败时保留手动复制的回退文案。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
