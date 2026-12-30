const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const base = process.env.TEST_BASE_URL || 'http://localhost:3000';

async function main() {
    const config = await fetch(`${base}/api/config`);
    assert.equal(config.status, 200);
    console.log('PASS: Application configuration');

    const types = await fetch(`${base}/api/public/event_types`);
    assert.equal(types.status, 200);
    console.log('PASS: Public event types');

    const login = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            usernameOrEmail: process.env.TEST_USERNAME,
            password: process.env.TEST_PASSWORD
        })
    });

    assert.equal(login.status, 200);
    const auth = await login.json();
    assert.ok(auth.token);
    console.log('PASS: Authentication');

    const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${auth.token}`
    };

    const meResponse = await fetch(`${base}/api/me`, { headers });
    assert.equal(meResponse.status, 200);

    const me = await meResponse.json();
    assert.ok(me.me.id);

    const payload = {
        client_request_id: randomUUID(),
        offline_owner_id: me.me.id,
        event_type: 1,
        description: 'CI Automated Sync Test',
        latitude: 39.9334,
        longitude: 32.8597,
        photo_urls: [],
        video_urls: []
    };

    async function submit(data) {
        const response = await fetch(`${base}/api/submit_olay`, {
            method: 'POST',
            headers,
            body: JSON.stringify(data)
        });

        return {
            status: response.status,
            body: await response.json()
        };
    }

    const first = await submit(payload);
    assert.equal(first.status, 200);
    assert.equal(first.body.success, true);
    assert.ok(first.body.event_id);
    console.log('PASS: Offline synchronization API');

    const replay = await submit(payload);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.success, true);
    assert.equal(replay.body.duplicate, true);
    assert.equal(replay.body.event_id, first.body.event_id);
    console.log('PASS: Duplicate prevention');

    const mismatch = await submit({
        ...payload,
        client_request_id: randomUUID(),
        offline_owner_id: Number(me.me.id) + 1
    });

    assert.equal(mismatch.status, 403);
    console.log('PASS: Account ownership protection');

    console.log('ALL API INTEGRATION TESTS PASSED');
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
