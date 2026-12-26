// window.close() is ignored once a tab has any history (the welcome page reached from settings), so
// ask the tabs API to close this tab. Neither call needs a permission.

export interface TabsApi {
  getCurrent(): Promise<{ id?: number } | undefined>;
  remove(tabId: number): Promise<unknown> | void;
}

export async function closeThisTab(tabs: TabsApi, fallback: () => void): Promise<void> {
  try {
    const tab = await tabs.getCurrent();
    if (tab?.id !== undefined) {
      await tabs.remove(tab.id);
      return;
    }
  } catch {
    /* fall through */
  }
  fallback();
}
