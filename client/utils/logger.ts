const dev = import.meta.env.DEV;

export const logger = {
  info(...args: unknown[]) {
    if (dev) console.info(...args);
  },
  error(...args: unknown[]) {
    console.error(...args);
  },
};
