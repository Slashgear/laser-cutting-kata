import { Database } from "bun:sqlite";
import { applySchema } from "./schema";

let instance: Database | null = null;

export function getDb(): Database {
  if (!instance) {
    instance = new Database(process.env.DB_PATH ?? "laser.db");
    applySchema(instance);
  }
  return instance;
}

export function createInMemoryDb(): Database {
  const db = new Database(":memory:");
  applySchema(db);
  return db;
}
