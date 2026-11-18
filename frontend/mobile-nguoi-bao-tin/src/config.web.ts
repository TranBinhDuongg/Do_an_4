// Web preview may use localhost while a physical phone uses the LAN/HTTPS API.
export const API_URL = (process.env.EXPO_PUBLIC_WEB_API_URL ?? process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
