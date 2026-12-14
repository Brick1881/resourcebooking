const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { ResourceStore } = require("../server");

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
