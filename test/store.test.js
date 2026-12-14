const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { ResourceStore, createApp } = require("../server");

async function createStore() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "resourcebooking-"));
  const store = new ResourceStore(path.join(directory, "resources.json"));
  await store.init();
  return store;
}

test("tracks checkout, takeover and return", async () => {
  const store = await createStore();
  const holderOne = { name: "Ada", phone: "111", deviceId: "device-one" };
  const holderTwo = { name: "Grace", phone: "222", deviceId: "device-two" };

  await store.recordEvent("camera", "checkout", holderOne);
  const takeover = await store.recordEvent("camera", "takeover", holderTwo);
  assert.equal(takeover.currentHolder.name, "Grace");
  assert.equal(takeover.history[0].previousHolder.name, "Ada");

  const returned = await store.recordEvent("camera", "return", holderTwo);
  assert.equal(returned.currentHolder, null);
  assert.equal(returned.history[0].action, "return");
});

test("rejects invalid possession transitions", async () => {
  const store = await createStore();
  const holder = { name: "Ada", phone: "111", deviceId: "device-one" };

  await assert.rejects(
    store.recordEvent("camera", "takeover", holder),
    /already available/,
  );
  await store.recordEvent("camera", "checkout", holder);
  await assert.rejects(
    store.recordEvent("camera", "checkout", holder),
    /already in possession/,
  );
});

test("creates resource with a unique direct-link slug", async () => {
  const store = await createStore();
  const resource = await store.createResource({
    name: "Club Camera 2",
    slug: "Club Camera 2",
    type: "camera",
  });

  assert.equal(resource.slug, "club-camera-2");
  await assert.rejects(
    store.createResource({ name: "Duplicate", slug: "club-camera-2", type: "camera" }),
    /already in use/,
  );
});

test("deletes a resource through the authenticated admin endpoint", async () => {
  const store = await createStore();
  const server = createApp(store, "test-admin-key");
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const unauthorized = await fetch(`${baseUrl}/api/admin/resources/camera`, {
      method: "DELETE",
    });
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${baseUrl}/api/admin/resources/camera`, {
      method: "DELETE",
      headers: { Authorization: "Bearer test-admin-key" },
    });
    assert.equal(authorized.status, 200);
    assert.equal((await authorized.json()).resource.slug, "camera");
    assert.equal(store.getResource("camera"), null);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
