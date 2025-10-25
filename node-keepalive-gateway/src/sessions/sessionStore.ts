export class SessionStore {
    private sessions: Map<string, any>;

    constructor() {
        this.sessions = new Map();
    }

    public setSession(sessionId: string, data: any): void {
        this.sessions.set(sessionId, data);
    }

    public getSession(sessionId: string): any | undefined {
        return this.sessions.get(sessionId);
    }

    public deleteSession(sessionId: string): void {
        this.sessions.delete(sessionId);
    }

    public clearSessions(): void {
        this.sessions.clear();
    }
}