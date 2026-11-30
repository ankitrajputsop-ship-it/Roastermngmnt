const { Schema, model } = require('mongoose');

const counterSchema = new Schema({
  _id: String,
  seq: { type: Number, default: 0 },
});

counterSchema.statics.next = async function next(key) {
  const doc = await this.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return doc.seq;
};

module.exports = model('Counter', counterSchema);
