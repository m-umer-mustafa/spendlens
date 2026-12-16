import mongoose from "mongoose";

let memoryServer = null;

/**
 * Connects to MongoDB. If MONGODB_URI is not set, an in-memory MongoDB is
 * started so the project runs with zero setup (data resets on restart).
 */
export async function connectDb() {
  let uri = process.env.MONGODB_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import("mongodb-memory-server");
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri("spendlens");
    console.log("[db] MONGODB_URI not set, using in-memory MongoDB");
  }
  // Each app keeps its own database, so several apps can share one cluster and one connection string.
  await mongoose.connect(uri, { dbName: process.env.MONGODB_DB || "spendlens" });
  console.log("[db] connected");
}

export async function disconnectDb() {
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
}
