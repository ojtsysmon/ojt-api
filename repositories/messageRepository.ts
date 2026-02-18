import { Message, MessageModel } from "../models/messageModel";
import { FilterQuery, UpdateQuery } from "mongoose";

export class MessageRepository {
  async getMessage(id: string): Promise<MessageModel | null> {
    return Message.findById(id)
      .populate("sender")
      .populate("receiver")
      .populate("readBy.user", "firstName lastName avatar")
      .exec();
  }

  async getMessages(query?: FilterQuery<MessageModel>): Promise<MessageModel[]> {
    return Message.find(query || {})
      .populate("sender")
      .populate("receiver")
      .populate("readBy.user", "firstName lastName avatar")
      .exec();
  }

  async createMessage(data: Partial<MessageModel>): Promise<MessageModel> {
    const message = await Message.create(data);
    return message.populate([
      { path: "sender" },
      { path: "receiver" },
      { path: "readBy.user", select: "firstName lastName avatar" }
    ]);
  }

  async updateMessage(
    id: string,
    data: Partial<MessageModel>
  ): Promise<MessageModel | null> {
    return Message.findByIdAndUpdate(id, data, { new: true })
      .populate("sender")
      .populate("receiver")
      .populate("readBy.user", "firstName lastName avatar")
      .exec();
  }

  async deleteMessage(id: string): Promise<MessageModel | null> {
    return Message.findByIdAndDelete(id)
      .populate("sender")
      .populate("receiver")
      .populate("readBy.user", "firstName lastName avatar")
      .exec();
  }

  async searchMessage(
    query: FilterQuery<MessageModel>
  ): Promise<MessageModel | null> {
    return Message.findOne(query)
      .populate("sender")
      .populate("receiver")
      .populate("readBy.user", "firstName lastName avatar")
      .exec();
  }

  async searchAndUpdate(
    query: FilterQuery<MessageModel>,
    update?: UpdateQuery<MessageModel>,
    options?: { multi?: boolean }
  ): Promise<MessageModel | null | { modifiedCount: number }> {
    if (!update) {
      return Message.findOne(query)
        .populate("sender")
        .populate("receiver")
        .populate("readBy.user", "firstName lastName avatar")
        .exec();
    }

    if (options?.multi) {
      const result = await Message.updateMany(query, update);
      return { modifiedCount: result.modifiedCount };
    }

    return Message.findOneAndUpdate(query, update, { new: true })
      .populate("sender")
      .populate("receiver")
      .populate("readBy.user", "firstName lastName avatar")
      .exec();
  }
  async deleteMessagesByUserId(userId: string): Promise<{ deletedCount: number }> {
    const result = await Message.deleteMany({
      $or: [{ sender: userId }, { receiver: userId }],
    });
    return { deletedCount: result.deletedCount };
  }
}
