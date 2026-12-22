/** La mémoire du navigateur. Elle peut manquer (navigation privée) ou être pleine : dans ce cas, rien n'est retenu. */
export const storage = {
  get: (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // Rien à faire.
    }
  },
};
