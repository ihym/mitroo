import { describe, expect, it } from "vite-plus/test";
import { createDocumentTexts } from "./document-texts";
import { createSchema, openDatabaseFile } from "./gemi-db";

const DAY = 24 * 60 * 60_000;

async function database() {
  const db = openDatabaseFile(":memory:");
  await createSchema(db);
  return db;
}

describe("saved document text", () => {
  it("comes back page by page, blank pages too", async () => {
    const texts = createDocumentTexts({ db: await database() });
    await texts.save("https://register.example/1", ["Κύκλος εργασιών", ""]);

    expect(await texts.find("https://register.example/1")).toEqual({
      pages: ["Κύκλος εργασιών", ""],
      fresh: true,
    });
    expect(await texts.find("https://register.example/2")).toBeNull();
  });

  it("is due another read after a month", async () => {
    let clock = 0;
    const texts = createDocumentTexts({
      db: await database(),
      now: () => clock,
    });
    await texts.save("a", ["first"]);

    clock = 31 * DAY;
    expect(await texts.find("a")).toEqual({ pages: ["first"], fresh: false });

    await texts.save("a", ["corrected"]);
    expect(await texts.find("a")).toEqual({
      pages: ["corrected"],
      fresh: true,
    });
  });

  it("makes room by dropping the oldest", async () => {
    // Each takes a little over 1,000 bytes: random text does not compress.
    const page = () =>
      Array.from({ length: 1_400 }, () =>
        String.fromCharCode(48 + Math.floor(Math.random() * 64)),
      ).join("");
    const texts = createDocumentTexts({
      db: await database(),
      maxBytes: 4_000,
    });
    for (const url of ["a", "b", "c", "d", "e", "f"]) {
      await texts.save(url, [page()]);
    }

    expect(await texts.find("a")).toBeNull();
    expect(await texts.find("e")).not.toBeNull();
    expect(await texts.find("f")).not.toBeNull();
  });

  it("never fails a read when the database does", async () => {
    const down = async () => {
      throw new Error("database blocked");
    };
    const texts = createDocumentTexts({ db: { read: down, write: down } });

    await expect(texts.save("a", ["text"])).resolves.toBeUndefined();
    expect(await texts.find("a")).toBeNull();
  });
});
