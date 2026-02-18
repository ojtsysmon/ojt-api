/**
 * Environment-aware logger utility
 * Prevents sensitive information from being logged in production
 */

const isDevelopment = process.env.NODE_ENV === 'development';

export const logger = {
    /**
     * Log general information (only in development)
     */
    log: (...args: any[]) => {
        if (isDevelopment) {
            console.log(...args);
        }
    },

    /**
     * Log errors (always logged, but sanitized in production)
     */
    error: (...args: any[]) => {
        if (isDevelopment) {
            console.error(...args);
        } else {
            // In production, log only error messages without sensitive data
            console.error('An error occurred. Check logs for details.');
        }
    },

    /**
     * Log warnings (only in development)
     */
    warn: (...args: any[]) => {
        if (isDevelopment) {
            console.warn(...args);
        }
    },

    /**
     * Log debug information (only in development)
     */
    debug: (...args: any[]) => {
        if (isDevelopment) {
            console.debug(...args);
        }
    },

    /**
     * Log information that should always be visible (like server start)
     */
    info: (...args: any[]) => {
        console.info(...args);
    },
};
