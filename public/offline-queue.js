
/**
 * DiDE Offline Data Collection
 * Dicle Berivan Sahin - 2220674030
 *
 * Persistent storage for offline point reports.
 */

window.DiDEOffline = (() => {
    'use strict';

    const DB_NAME = 'dide-offline-db';
    const DB_VERSION = 1;
    const STORE = 'pending_events';

    let dbPromise;

    function openDB() {
        if (!dbPromise) {
            dbPromise = new Promise((resolve, reject) => {
                const request = indexedDB.open(DB_NAME, DB_VERSION);

                request.onupgradeneeded = () => {
                    const db = request.result;

                    if (!db.objectStoreNames.contains(STORE)) {
                        const store = db.createObjectStore(STORE, {
                            keyPath: 'id'
                        });

                        store.createIndex('owner', 'owner');
                    }
                };

                request.onsuccess = () => resolve(request.result);
                request.onerror = () => {
                    dbPromise = null;
                    reject(request.error);
                };
            });
        }

        return dbPromise;
    }

    async function transaction(mode, action) {
        const db = await openDB();

        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const store = tx.objectStore(STORE);
            const request = action(store);

            tx.oncomplete = () => resolve(request.result);
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    }

    function ownerKey(user) {
        if (!user || user.id == null || !user.username) {
            throw new Error('Authenticated user required');
        }

        return String(user.id) + ':' + user.username;
    }

    async function enqueue(payload, user, id = crypto.randomUUID()) {
        if (payload.photo_urls?.length || payload.video_urls?.length) {
            throw new Error('Offline media is not supported');
        }

        const record = {
            id,
            owner: ownerKey(user),
            payload: {
                ...payload,
                client_request_id: id
            },
            createdAt: new Date().toISOString()
        };

        await transaction('readwrite', store => store.put(record));

        window.dispatchEvent(new Event('dide-queue-change'));

        return record;
    }

    async function pending(user) {
        const owner = ownerKey(user);

        const records = await transaction(
            'readonly',
            store => store.index('owner').getAll(owner)
        );

        return records.sort(
            (a, b) => a.createdAt.localeCompare(b.createdAt)
        );
    }

    async function remove(id, user) {
        const owner = ownerKey(user);
        const db = await openDB();

        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            const store = tx.objectStore(STORE);
            const request = store.get(id);

            request.onsuccess = () => {
                if (request.result?.owner === owner) {
                    store.delete(id);
                }
            };

            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });

        window.dispatchEvent(new Event('dide-queue-change'));
    }

    async function failed(user) {
        const records = await pending(user);
        return records.filter(record => record.status === 'failed');
    }

    async function markFailed(id, user, errorCode) {
        const owner = ownerKey(user);
        const db = await openDB();

        await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, 'readwrite');
            const store = tx.objectStore(STORE);
            const request = store.get(id);

            request.onsuccess = () => {
                const record = request.result;

                if (record && record.owner === owner) {
                    record.status = 'failed';
                    record.lastError = String(errorCode);
                    record.failedAt = new Date().toISOString();
                    store.put(record);
                }
            };

            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });

        window.dispatchEvent(new Event('dide-queue-change'));
    }

    async function count(user) {
        return (await pending(user)).length;
    }

    return {
        openDB,
        enqueue,
        pending,
        remove,
        failed,
        markFailed,
        count
    };

})();

