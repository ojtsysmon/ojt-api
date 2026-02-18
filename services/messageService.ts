import { FilterQuery } from "mongoose";
import { AppError } from "../middleware/errorHandler";
import { Message, MessageModel } from "../models/messageModel";
import { MessageRepository } from "../repositories/messageRepository";
import { EmailService } from "./emailService";

export class MessageService {
  private messageRepository: MessageRepository;
  private emailService: EmailService;

  constructor() {
    this.messageRepository = new MessageRepository();
    this.emailService = new EmailService();
  }

  async getMessage(id: string, userId?: string): Promise<MessageModel | null> {
    const message = await this.messageRepository.getMessage(id);
    if (!message) {
      throw new AppError("Message not found", 404);
    }

    // Socket.IO removed for Vercel compatibility

    return message;
  }

  async getMessages(userId?: string): Promise<MessageModel[]> {
    let query: any = {};

    if (userId) {
      // Find conversations where the user is a participant
      // We need to import ConversationRepository here or inject it, but for now let's use the Conversation model directly or assume we can filter on receiver
      // Actually simpler:
      // Messages where:
      // 1. sender is user
      // 2. receiver is user (direct)
      // 3. receiver is a Conversation AND user is in participants (We need to look up conversations first or use aggregation)

      // Efficient approach: Get all conversation IDs the user is in.
      const { Conversation } = await import("../models/conversationModel");
      const userConversations = await Conversation.find({ participants: userId }).select('_id');
      const conversationIds = userConversations.map(c => c._id);

      query = {
        $or: [
          { sender: userId },
          { receiver: userId },
          { receiver: { $in: conversationIds }, receiverModel: 'Conversation' }
        ]
      };
    }

    const messages = await this.messageRepository.getMessages(query);

    // Socket.IO removed for Vercel compatibility

    return messages;
  }

  async createMessage(data: Partial<MessageModel>) {
    if (!data) {
      throw new AppError("Message data are required", 400);
    }

    // Auto-detect receiver model if not provided
    if (data.receiver && !data.receiverModel) {
      // Check if receiver is a user or conversation
      const { Conversation } = await import("../models/conversationModel");
      const conversation = await Conversation.findById(data.receiver);
      data.receiverModel = conversation ? 'Conversation' : 'User';
    }

    const message = await this.messageRepository.createMessage(data);

    // Socket.IO removed for Vercel compatibility - messages will update on next fetch

    // Send email notification to recipient (ONLY for direct messages)
    if (message.receiverModel === 'User') {
      try {
        await this.emailService.sendMessageNotificationToRecipient(message);
      } catch (error) {
        console.error("Failed to send message email notification:", error);
      }
    } else if (message.receiverModel === 'Conversation') {
      try {
        const conversationId = (message.receiver as any)._id ? (message.receiver as any)._id.toString() : String(message.receiver);
        await this.emailService.sendGroupMessageNotification(message, conversationId);
      } catch (error) {
        console.error("Failed to send group message notification:", error);
      }
    }

    return message;
  }

  async updateMessage(
    id: string,
    content: string,
    userId: string
  ): Promise<MessageModel | null> {
    const message = await this.messageRepository.getMessage(id);
    if (!message) {
      throw new AppError("Message not found", 404);
    }

    // Verify sender
    if (String((message.sender as any)._id || message.sender) !== userId) {
      throw new AppError("You can only edit your own messages", 403);
    }

    const updatedMessage = await this.messageRepository.updateMessage(id, { content });

    // Socket.IO removed for Vercel compatibility

    return updatedMessage;
  }

  async deleteMessage(id: string, userId: string): Promise<void> {
    const message = await this.messageRepository.getMessage(id);
    if (!message) {
      throw new AppError("Message not found", 404);
    }

    // Verify sender
    if (String((message.sender as any)._id || message.sender) !== userId) {
      throw new AppError("You can only delete your own messages", 403);
    }

    await this.messageRepository.deleteMessage(id);

    // Socket.IO removed for Vercel compatibility
  }

  async markAsRead(
    messageId: string,
    userId: string
  ): Promise<MessageModel | null> {
    const message = await this.messageRepository.getMessage(messageId);
    if (!message) {
      throw new AppError("Message not found", 404);
    }

    // Check if already read by user
    const alreadyRead = message.readBy && message.readBy.some((entry: any) =>
      (entry.user._id || entry.user).toString() === userId
    );

    if (alreadyRead) {
      return message;
    }

    const updatedMessage = await this.messageRepository.updateMessage(messageId, {
      $push: { readBy: { user: userId, readAt: new Date() } },
      isRead: true // Keep legacy flag for now
    } as any);

    // Socket.IO removed for Vercel compatibility

    return updatedMessage;
  }

  async markAllAsRead(userId: string): Promise<void> {
    // This is typically for "Mark all unread as read"
    // We need to find messages where receiver=userId OR (receiver=Group AND !readBy.includes(userId))
    // Simplification for now: Just standard logic
    const query = {
      $or: [
        { receiver: userId, receiverModel: 'User', isRead: false },
        // Add more complex query for group chats if needed later
      ]
    };

    // This is a bit tricky with updateMany and $push if we want to avoid duplicates without extensive query...
    // For now, let's stick to the simple legacy implementation for "Mark All" or iterate.
    // Iterating is safer for $addToSet behavior but slower. 
    // Given the constraints and typical "Mark all as read" usage in notifications, legacy is fine for clearing badge.

    await this.messageRepository.searchAndUpdate(query, { isRead: true }, { multi: true });

    // Socket.IO removed for Vercel compatibility
  }

  async markConversationAsRead(
    targetId: string,
    userId: string,
    type: 'direct' | 'group'
  ): Promise<void> {
    let query: any = {
      // We want messages that are NOT read by this user yet
      'readBy.user': { $ne: userId }
    };

    if (type === 'group') {
      query.receiver = targetId;
      query.receiverModel = 'Conversation';
      // Exclude messages sent by self usually, OR just mark them all 'seen' (doesn't hurt)
    } else {
      // Direct message: Messages sent BY the target TO us
      query.sender = targetId;
      query.receiver = userId;
      query.receiverModel = 'User';
    }

    // We can't easily use searchAndUpdate (updateMany) with $push and distinct user check in one go cleanly in Mongoose without complex aggregation pipeline updates (MongoDB 4.2+).
    // Simpler approach for reliability: Find IDs first, then update them.
    const messagesToUpdate = await this.messageRepository.getMessages(query);

    if (messagesToUpdate.length === 0) return;

    const messageIds = messagesToUpdate.map(m => m._id);

    // Update DB
    // Update DB
    await Message.updateMany(
      { _id: { $in: messageIds } },
      {
        $addToSet: { readBy: { user: userId, readAt: new Date() } },
        $set: { isRead: true } // Legacy support
      }
    );

    // Socket.IO removed for Vercel compatibility
  }

  async searchMessage(
    query: FilterQuery<MessageModel>,
    userId?: string
  ): Promise<MessageModel | null> {
    const caseInsensitiveQuery = Object.keys(query).reduce((acc, key) => {
      const value = query[key];
      if (typeof value === "string") {
        acc[key] = { $regex: new RegExp(value, "i") };
      } else {
        acc[key] = value;
      }
      return acc;
    }, {} as FilterQuery<MessageModel>);

    const message = await this.messageRepository.searchMessage(caseInsensitiveQuery);

    // Socket.IO removed for Vercel compatibility

    return message;
  }
}
