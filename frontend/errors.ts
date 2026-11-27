// Errors nobody caught, written to the plugin's log file (testers send that file, not Steam's console): an exception or a
// rejected promise whose stack runs through this plugin's bundle, and a crash while drawing the settings panel. Every other
// plugin's errors are left alone. Lines carry the message and the top frames with paths removed, never a payload.
import { Component, createElement, type ReactNode } from 'react';
import { logger } from './logger';

const MINE = /steam-cartridges-third-party/i;

/** The message and up to 4 stack frames, each cut to file:line:col with no folder (AGENTS rule 7). Pure. */
export function describe(err: unknown): string {
    const e = err as any;
    const message = String(e?.message ?? e ?? 'unknown').slice(0, 200);
    const frames = String(e?.stack ?? '')
        .split('\n')
        .slice(1, 5)
        .map((l) => l.trim().replace(/\(?(?:[a-z]+:\/\/|[a-z]:[\\/]|\/)[^\s)]*[\\/]([^\\/\s)]+)\)?/gi, '$1'))
        .filter(Boolean);
    return `${e?.name ?? 'Error'}: ${message}${frames.length ? ` @ ${frames.join(' < ')}` : ''}`;
}

function ours(err: unknown, filename?: string): boolean {
    return MINE.test(String((err as any)?.stack ?? '')) || MINE.test(String(filename ?? ''));
}

let installed = false;
/** Once per session: window error / unhandledrejection listeners for this plugin's code. */
export function installErrorCapture(): void {
    if (installed) return;
    installed = true;
    try {
        window.addEventListener('error', (ev: ErrorEvent) => {
            if (ours(ev.error, ev.filename)) logger.error('[uncaught]', describe(ev.error ?? ev.message));
        });
        window.addEventListener('unhandledrejection', (ev: PromiseRejectionEvent) => {
            if (ours(ev.reason)) logger.error('[uncaught promise]', describe(ev.reason));
        });
    } catch {
        // a host without window events: nothing to capture
    }
}

/** Wraps a panel: a render crash leaves a `[render]` line and a short note instead of Steam's generic error box. */
export class LoggedBoundary extends Component<{ name: string; children?: ReactNode }, { failed: boolean }> {
    override state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    override componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
        const where = String(info?.componentStack ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3).join(' < ');
        logger.error(`[render] ${this.props.name} failed:`, describe(error), where ? `in ${where}` : '');
    }
    override render() {
        if (this.state.failed) {
            return createElement('div', { style: { padding: '12px 16px', opacity: 0.8 } },
                'This panel hit an error. It is written to steam-cartridges-third-party.log in Steam\'s millennium/config folder.');
        }
        return this.props.children ?? null;
    }
}
