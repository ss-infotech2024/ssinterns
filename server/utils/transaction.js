// src/utils/transaction.js
// Runs fn(session) inside a MongoDB transaction when the deployment supports
// it (Atlas replica sets do). On a standalone server (local mongod) it runs
// fn(null) without one — callers then rely on their own compensation steps.
import mongoose from "mongoose";

const supportsTransactions = () => {
  const type = mongoose.connection.getClient()?.topology?.description?.type || "";
  return /ReplicaSet|Sharded|LoadBalanced/i.test(type);
};

export const withTransaction = async (fn) => {
  if (!supportsTransactions()) return fn(null);
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
};
