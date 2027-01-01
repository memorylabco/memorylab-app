/** Whether this build works offline. Each place v2 is deployed sets it in its .env file. */
export const keepsForOffline = import.meta.env.VITE_SERVICE_WORKER === 'on';
