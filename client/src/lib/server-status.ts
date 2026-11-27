export type ServerStatusData = {
    version: string;
    release: {
        version: string;
        update: boolean;
    } | null;
    uptime: number;
    warnings: string[];
    backup: {
        last: {
            at: string;
            size: number;
        } | null;
        attempt: {
            at: string;
            ok: boolean;
        } | null;
        count: number;
        keep: number;
        next: string | null;
    };
    storage: {
        data: number | null;
        database: number | null;
        free: number | null;
        total: number | null;
        used: number | null;
    };
    accounts: number;
    pending: number;
    push: number;
    config: {
        vapid: boolean;
        smtp: boolean;
        appUrl: boolean;
    };
    nextcloud: {
        count: number;
        last: string | null;
        errors: number;
    };
    calendars: {
        checked: number;
        errors: number;
    };
};
