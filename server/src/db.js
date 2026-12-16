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
  await mongoose.connect(uri);
  console.log("[db] connected");
}

export async function disconnectDb() {
  await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
}
