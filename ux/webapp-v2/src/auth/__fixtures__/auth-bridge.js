/**
 * Content script for handling authentication bridge between webapp and extension
 * This script is injected into the webapp login page to facilitate messaging
 */

// Only run on login page with extension auth parameter
const urlParams = new URLSearchParams(window.location.search);
const isExtensionAuth = urlParams.get('extensionAuth') === 'true';

if (isExtensionAuth) {
  // Listen for auth success message from the webapp
  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) {
      return;
    }
    
    if (event.data.type === 'AUTH_SUCCESS') {

      // Send message to extension background script
      chrome.runtime.sendMessage({
        type: 'AUTH_SUCCESS',
        user: event.data.user,
        token: event.data.token,
        refreshToken: event.data.refreshToken
      }).then(() => {
      }).catch((error) => {
        console.error('Failed to send message to extension:', error);
      });
    }
    
    if (event.data.type === 'AUTH_ERROR') {
      // Send error to extension
      chrome.runtime.sendMessage({
        type: 'AUTH_ERROR',
        error: event.data.error
      }).catch((error) => {
        console.error('Failed to send error to extension:', error);
      });
    }
  });
  
  // Notify webapp that extension bridge is ready
  window.dispatchEvent(new CustomEvent('extensionBridgeReady'));
}