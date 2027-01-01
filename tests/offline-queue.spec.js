const { test, expect } = require('@playwright/test');

const owner = { id: 1, username: 'test_owner' };
const other = { id: 2, username: 'test_other' };

const payload = {
    event_type: 1,
    description: 'CI Offline Test',
    latitude: 39.9334,
    longitude: 32.8597,
    photo_urls: [],
    video_urls: []
};

test.beforeEach(async ({ page }) => {
    await page.route('http://localhost:9876/**', route =>
        route.fulfill({
            contentType: 'text/html',
            body: '<html><body>DiDE CI Test</body></html>'
        })
    );

    await page.goto('http://localhost:9876/');
    await page.addScriptTag({
        path: 'public/offline-queue.js'
    });
});

test('Queue creation', async ({ page }) => {
    const result = await page.evaluate(async ({ payload, owner }) => {
        const record = await window.DiDEOffline.enqueue(payload, owner);
        return {
            record,
            count: await window.DiDEOffline.count(owner)
        };
    }, { payload, owner });

    expect(result.count).toBe(1);
    expect(result.record.payload.description).toBe(payload.description);
    expect(result.record.payload.client_request_id).toBe(result.record.id);
});

test('Data persistence after reload', async ({ page }) => {
    await page.evaluate(async ({ payload, owner }) => {
        await window.DiDEOffline.enqueue(payload, owner);
    }, { payload, owner });

    await page.reload();
    await page.addScriptTag({ path: 'public/offline-queue.js' });

    const count = await page.evaluate(
        owner => window.DiDEOffline.count(owner), owner
    );

    expect(count).toBe(1);
});

test('Account isolation', async ({ page }) => {
    const counts = await page.evaluate(async ({ payload, owner, other }) => {
        await window.DiDEOffline.enqueue(payload, owner);
        return [
            await window.DiDEOffline.count(owner),
            await window.DiDEOffline.count(other)
        ];
    }, { payload, owner, other });

    expect(counts).toEqual([1, 0]);
});

test('Unauthorized removal is prevented', async ({ page }) => {
    const count = await page.evaluate(async ({ payload, owner, other }) => {
        const record = await window.DiDEOffline.enqueue(payload, owner);
        await window.DiDEOffline.remove(record.id, other);
        return window.DiDEOffline.count(owner);
    }, { payload, owner, other });

    expect(count).toBe(1);
});

test('UUID preservation', async ({ page }) => {
    const count = await page.evaluate(async ({ payload, owner }) => {
        const id = crypto.randomUUID();
        await window.DiDEOffline.enqueue(payload, owner, id);
        await window.DiDEOffline.enqueue(payload, owner, id);
        return window.DiDEOffline.count(owner);
    }, { payload, owner });

    expect(count).toBe(1);
});

test('Offline media is rejected', async ({ page }) => {
    const result = await page.evaluate(async ({ payload, owner }) => {
        try {
            await window.DiDEOffline.enqueue({
                ...payload,
                photo_urls: ['test.jpg']
            }, owner);
            return 'accepted';
        } catch (error) {
            return error.message;
        }
    }, { payload, owner });

    expect(result).toBe('Offline media is not supported');
});

test('Successful queue removal', async ({ page }) => {
    const count = await page.evaluate(async ({ payload, owner }) => {
        const record = await window.DiDEOffline.enqueue(payload, owner);
        await window.DiDEOffline.remove(record.id, owner);
        return window.DiDEOffline.count(owner);
    }, { payload, owner });

    expect(count).toBe(0);
});

test('Failed report is retained', async ({ page }) => {
    const result = await page.evaluate(async ({ payload, owner }) => {
        const record = await window.DiDEOffline.enqueue(payload, owner);

        await window.DiDEOffline.markFailed(
            record.id, owner, 'gecersiz_event_type'
        );

        return {
            records: await window.DiDEOffline.pending(owner),
            failed: await window.DiDEOffline.failed(owner)
        };
    }, { payload, owner });

    expect(result.records).toHaveLength(1);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].status).toBe('failed');
    expect(result.failed[0].lastError).toBe('gecersiz_event_type');
    expect(Date.parse(result.failed[0].failedAt)).not.toBeNaN();
    expect(result.failed[0].payload.description).toBe(payload.description);
});

test('Failed status persists after reload', async ({ page }) => {
    await page.evaluate(async ({ payload, owner }) => {
        const record = await window.DiDEOffline.enqueue(payload, owner);

        await window.DiDEOffline.markFailed(
            record.id, owner, 'outside_boundary'
        );
    }, { payload, owner });

    await page.reload();
    await page.addScriptTag({ path: 'public/offline-queue.js' });

    const failed = await page.evaluate(
        owner => window.DiDEOffline.failed(owner), owner
    );

    expect(failed).toHaveLength(1);
    expect(failed[0].lastError).toBe('outside_boundary');
});

test('Unauthorized failure marking is prevented', async ({ page }) => {
    const result = await page.evaluate(async ({ payload, owner, other }) => {
        const record = await window.DiDEOffline.enqueue(payload, owner);

        await window.DiDEOffline.markFailed(
            record.id, other, 'gecersiz_event_type'
        );

        return {
            records: await window.DiDEOffline.pending(owner),
            failed: await window.DiDEOffline.failed(owner)
        };
    }, { payload, owner, other });

    expect(result.records).toHaveLength(1);
    expect(result.failed).toHaveLength(0);
});

test('Failed records remain isolated by account', async ({ page }) => {
    const result = await page.evaluate(async ({ payload, owner, other }) => {
        const record = await window.DiDEOffline.enqueue(payload, owner);

        await window.DiDEOffline.markFailed(
            record.id, owner, 'gecersiz_event_type'
        );

        await window.DiDEOffline.enqueue(payload, other);

        return {
            ownerFailed: await window.DiDEOffline.failed(owner),
            otherFailed: await window.DiDEOffline.failed(other),
            otherRecords: await window.DiDEOffline.pending(other)
        };
    }, { payload, owner, other });

    expect(result.ownerFailed).toHaveLength(1);
    expect(result.otherFailed).toHaveLength(0);
    expect(result.otherRecords).toHaveLength(1);
});
