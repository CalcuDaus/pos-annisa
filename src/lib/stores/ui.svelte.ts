// Reactive UI Store for Responsive Layout, AI Assistant Drawer & Real-Time Balance Sync
let isSidebarOpen = $state(false);
let isAiDrawerOpen = $state(false);
let dataVersion = $state(0);

export const ui = {
  get isSidebarOpen() {
    return isSidebarOpen;
  },
  toggleSidebar() {
    isSidebarOpen = !isSidebarOpen;
  },
  closeSidebar() {
    isSidebarOpen = false;
  },
  openSidebar() {
    isSidebarOpen = true;
  },

  get isAiDrawerOpen() {
    return isAiDrawerOpen;
  },
  toggleAiDrawer() {
    isAiDrawerOpen = !isAiDrawerOpen;
  },
  openAiDrawer() {
    isAiDrawerOpen = true;
  },
  closeAiDrawer() {
    isAiDrawerOpen = false;
  },

  get dataVersion() {
    return dataVersion;
  },
  notifyDataChanged() {
    dataVersion += 1;
  },
};
