/**
 * Background service worker (Manifest V3).
 * Opens the side panel when the extension icon is clicked.
 */

chrome.runtime.onInstalled.addListener(() => {
  // Open the side panel automatically on action click
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});
