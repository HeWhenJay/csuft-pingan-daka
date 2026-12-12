import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type AccountVerifySnapshot = {
    valid: boolean;
    checkedAt: string;
    latencyMs: number;
    userName?: string;
    schoolName?: string;
    accountNo?: string;
    taskName?: string;
    signStatusName?: string;
    alreadySigned?: boolean;
    isOnLeave?: boolean;
    signStartTime?: string;
    signEndTime?: string;
    error?: string | null;
};

export type AccountMetaRecord = {
    label?: string;
    lastVerify?: AccountVerifySnapshot;
};

type AccountMetaStore = {
    version: 1;
    byHash: Record<string, AccountMetaRecord>;
};

const STORE_REL_PATH = path.join('.codex-tools', 'account-meta.json');

export function hashOpenId(openid: string): string {
    return createHash('sha256').update(openid.trim()).digest('hex').slice(0, 16);
}

export async function loadAccountMeta(projectRoot: string): Promise<AccountMetaStore> {
    const storePath = path.join(projectRoot, STORE_REL_PATH);
    if (!existsSync(storePath)) {
        return { version: 1, byHash: {} };
    }
    try {
        const raw = await readFile(storePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<AccountMetaStore>;
        if (parsed && typeof parsed.byHash === 'object' && parsed.byHash !== null) {
            return { version: 1, byHash: parsed.byHash };
        }
    }
    catch {
        // ignore corrupted meta file
    }
    return { version: 1, byHash: {} };
}

export async function saveAccountMeta(projectRoot: string, store: AccountMetaStore): Promise<void> {
    const storePath = path.join(projectRoot, STORE_REL_PATH);
    await mkdir(path.dirname(storePath), { recursive: true });
    const tmpPath = `${storePath}.${process.pid}.${Date.now()}.tmp`;
    try {
        await writeFile(tmpPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
        await rename(tmpPath, storePath);
    }
    catch (error) {
        await unlink(tmpPath).catch(() => undefined);
        throw error;
    }
}

export async function setAccountLabels(projectRoot: string, labelsByOpenId: Record<string, string>): Promise<void> {
    const store = await loadAccountMeta(projectRoot);
    for (const [openid, label] of Object.entries(labelsByOpenId)) {
        const key = hashOpenId(openid);
        const trimmed = label.trim().slice(0, 32);
        const existing = store.byHash[key] ?? {};
        store.byHash[key] = { ...existing, label: trimmed };
    }
    await saveAccountMeta(projectRoot, store);
}

export async function recordAccountVerify(projectRoot: string, openid: string, snapshot: AccountVerifySnapshot): Promise<void> {
    const store = await loadAccountMeta(projectRoot);
    const key = hashOpenId(openid);
    const existing = store.byHash[key] ?? {};
    store.byHash[key] = {
        ...existing,
        lastVerify: snapshot,
        label: existing.label || snapshot.userName || undefined,
    };
    await saveAccountMeta(projectRoot, store);
}
