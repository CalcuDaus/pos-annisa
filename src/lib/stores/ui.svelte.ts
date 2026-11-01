// Reactive UI Store for Responsive Layout & Mobile Drawer
let isSidebarOpen = $state(false);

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
  }
};
