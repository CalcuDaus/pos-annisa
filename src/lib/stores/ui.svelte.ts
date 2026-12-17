// Reactive UI Store for Responsive Layout, AI Assistant Drawer & Real-Time Balance Sync
let isSidebarOpen = $state(false);
let isAiDrawerOpen = $state(false);
let dataVersion = $state(0);
let isRefreshing = $state(false);

export const ui = {
  get isSidebarOpen() {
    return isSidebarOpen;
  },
  toggleSidebar() {
    isSidebarOpen = !isSidebarOpen;
    if (isSidebarOpen) {
      isAiDrawerOpen = false;
    }
  },
  closeSidebar() {
    isSidebarOpen = false;
  },
  openSidebar() {
    isSidebarOpen = true;
    isAiDrawerOpen = false;
  },

  get isAiDrawerOpen() {
    return isAiDrawerOpen;
  },
  toggleAiDrawer() {
    isAiDrawerOpen = !isAiDrawerOpen;
    if (isAiDrawerOpen) {
      isSidebarOpen = false;
    }
  },
  closeAiDrawer() {
    isAiDrawerOpen = false;
  },
  openAiDrawer() {
    isAiDrawerOpen = true;
    isSidebarOpen = false;
  },

  get dataVersion() {
    return dataVersion;
  },
  notifyDataChanged() {
    dataVersion += 1;
  },

  get isRefreshing() {
    return isRefreshing;
  },
  setRefreshing(val: boolean) {
    isRefreshing = val;
  },
};
