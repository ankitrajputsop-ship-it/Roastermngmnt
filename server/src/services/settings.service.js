const { OrgSettings } = require('../models');

let cache = null;
let cacheAt = 0;
const TTL = 60 * 1000;

async function getSettings() {
  if (cache && Date.now() - cacheAt < TTL) return cache;
  let doc = await OrgSettings.findById('singleton').lean();
  if (!doc) {
    doc = (await OrgSettings.create({ _id: 'singleton' })).toObject();
  }
  cache = doc;
  cacheAt = Date.now();
  return doc;
}

function invalidate() {
  cache = null;
  cacheAt = 0;
}

async function updateSettings(actor, patch) {
  const doc = await OrgSettings.findByIdAndUpdate(
    'singleton',
    { $set: { ...patch, updatedBy: actor.userId } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();
  invalidate();
  return doc;
}

module.exports = { getSettings, updateSettings, invalidate };
