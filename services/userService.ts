import { FilterQuery } from "mongoose";
import * as bcrypt from "bcryptjs";
import { TokenPayload } from "../helpers/interface";
import { AppError } from "../middleware/errorHandler";
import { UserModel } from "../models/userModel";
import { UserRepository } from "../repositories/userRepository";
import { DocumentsRepository } from "../repositories/documentRepository";
import { MessageRepository } from "../repositories/messageRepository";
import { TaskRepository } from "../repositories/taskRepository";

// *Purpose: This service class is responsible for handling the business logic of the user entity. It interacts with the user repository to perform CRUD operations on the user entity.
export class UserService {
  private userRepository: UserRepository;
  private documentRepository: DocumentsRepository;
  private messageRepository: MessageRepository;
  private taskRepository: TaskRepository;

  constructor() {
    this.userRepository = new UserRepository();
    this.documentRepository = new DocumentsRepository();
    this.messageRepository = new MessageRepository();
    this.taskRepository = new TaskRepository();
  }

  async getUser(id: string): Promise<UserModel | null> {
    const user = await this.userRepository.getUser(id);
    if (!user) {
      throw new AppError("User not found", 404);
    }
    return user;
  }

  async getDashboard(userId: string, targetRole: string, requestingUser?: TokenPayload): Promise<any> {

    let program: "bsit" | "bsba" | undefined = undefined;

    if (requestingUser?.role === 'coordinator') {
      program = requestingUser.program as "bsit" | "bsba";
    } else {
      const targetUser = await this.userRepository.getUser(userId);
      if (targetUser && (targetUser.role === 'coordinator' || targetUser.role === 'student')) {
        program = targetUser.program;
      }
    }

    const dashboardData = await this.userRepository.userDashboard(userId, targetRole, program);

    if (!dashboardData || dashboardData.length === 0) {
      throw new AppError("Dashboard data not found", 404);
    }

    return dashboardData[0];
  }

  async getUserDashboard(userId: string, userRole: string, requestingUser?: TokenPayload): Promise<any> {
    return this.getDashboard(userId, userRole, requestingUser);
  }

  async getUsers(requestingUser?: TokenPayload): Promise<UserModel[]> {
    const query: any = {};
    if (requestingUser?.role === 'coordinator' && requestingUser.program) {
      query.program = requestingUser.program;
    }
    return this.userRepository.getUsers(query);
  }

  async getStudentsByCompany(companyId: string): Promise<UserModel[]> {
    return this.userRepository.getUsers({
      "metadata.company": companyId,
      "role": "student"
    });
  }

  async createUser(userData: Partial<UserModel>, requestingUser?: TokenPayload) {
    if (!userData.firstName || !userData.lastName) {
      throw new AppError("User firstname and lastname data are required", 400);
    }

    if (!userData.email) {
      throw new AppError("Email is required", 400);
    }

    if (!userData.role) {
      throw new AppError("Invalid role. Must be admin, coordinator, or student", 400);
    }

    // Program Isolation: If coordinator, force program
    if (requestingUser?.role === 'coordinator') {
      if (!requestingUser.program) {
        throw new AppError("Coordinator has no program assigned", 500);
      }
      userData.program = requestingUser.program as "bsit" | "bsba";
    }

    const existingUserByEmail = await this.userRepository.searchAndUpdate({
      email: userData.email,
    });

    if (existingUserByEmail) {
      throw new AppError("User with this email already exists", 400);
    }

    // Hash password before creating user
    if (userData.password) {
      userData.password = await bcrypt.hash(userData.password, 10);
    }

    const createdUser = await this.userRepository.createUser(userData);

    // Auto-add to program group
    if (userData.program && (userData.role === 'student' || userData.role === 'coordinator')) {
      try {
        const { ConversationService } = await import("./conversationService");
        const conversationService = new ConversationService();
        const { Message } = await import("../models/messageModel");

        // Ensure group exists
        let group = await conversationService.getProgramGroup(userData.program as "bsit" | "bsba");

        if (!group) {
          // Create group with Coordinator (requestingUser) as admin if available
          const adminId = requestingUser?.role === 'coordinator' ? requestingUser.id : createdUser._id;
          const groupName = userData.program.toUpperCase() + " Group Chat";

          group = await conversationService.createProgramGroup(
            userData.program as "bsit" | "bsba",
            adminId,
            groupName
          );
        }

        // Add the new student to the group
        await conversationService.addUserToGroup(group._id, createdUser._id);

        // If the coordinator triggered this and isn't in the group yet (e.g. group existed before but they weren't in it), add them
        if (requestingUser?.role === 'coordinator') {
          // Check if already in? addUserToGroup typically handles duplicates or we can just try
          await conversationService.addUserToGroup(group._id, requestingUser.id);
        }

        // Send "Just hopped in!" message
        await Message.create({
          sender: createdUser._id,
          receiver: group._id,
          receiverModel: 'Conversation',
          content: `${createdUser.firstName} ${createdUser.lastName} just hopped in!`,
          sentAt: new Date()
        });

      } catch (error) {
        console.error("Failed to add user to program group:", error);
        // Non-blocking error
      }
    }

    return createdUser;
  }

  async updateUser(updateData: Partial<UserModel>): Promise<UserModel | null> {
    if (!updateData._id) {
      throw new AppError("User ID is required", 400);
    }

    // Hash password if it's being updated
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 10);
    }

    const user = await this.userRepository.updateUser(updateData._id, updateData);
    if (!user) {
      throw new AppError("User not found", 404);
    }

    // Check if program was updated, if so, add to new group (optional: remove from old?)
    if (updateData.program && (user.role === 'student' || user.role === 'coordinator')) {
      try {
        const { ConversationService } = await import("./conversationService");
        const conversationService = new ConversationService();
        let group = await conversationService.getProgramGroup(updateData.program as "bsit" | "bsba");
        if (!group) {
          const groupName = updateData.program.toUpperCase() + " Group Chat";
          group = await conversationService.createProgramGroup(updateData.program as "bsit" | "bsba", user._id, groupName);
        } else {
          await conversationService.addUserToGroup(group._id, user._id);
        }
      } catch (error) {
        console.error("Failed to update user program group:", error);
      }
    }

    return user;
  }

  async deleteUser(id: string): Promise<UserModel | null> {
    const user = await this.userRepository.deleteUser(id);
    if (!user) {
      throw new AppError("User not found", 404);
    }
    return user;
  }

  async restoreUser(id: string): Promise<UserModel | null> {
    const user = await this.userRepository.restoreUser(id);
    if (!user) {
      throw new AppError("User not found", 404);
    }
    return user;
  }

  async permanentDeleteUser(id: string): Promise<UserModel | null> {
    // Cascade delete related data
    await this.documentRepository.deleteDocumentsByStudentId(id);
    await this.messageRepository.deleteMessagesByUserId(id);
    await this.taskRepository.removeStudentFromTasks(id);

    const user = await this.userRepository.permanentDeleteUser(id);
    if (!user) {
      throw new AppError("User not found", 404);
    }
    return user;
  }

  async getArchivedUsers(requestingUser?: TokenPayload): Promise<UserModel[]> {
    const filter: FilterQuery<UserModel> = {};
    if (requestingUser?.role === 'coordinator' && requestingUser.program) {
      filter.program = requestingUser.program;
    }
    return this.userRepository.getArchivedUsers(filter);
  }

  async searchUser(
    query: FilterQuery<UserModel>,
    options?: { multiple?: boolean },
    requestingUser?: TokenPayload
  ): Promise<UserModel | UserModel[]> {
    // Fields that require exact matching (not regex)
    const exactMatchFields = ["role", "program", "email"];

    // Check for coordinator program isolation
    if (requestingUser?.role === 'coordinator' && requestingUser.program) {
      // Enforce program filter
      query.program = requestingUser.program;
    }

    const caseInsensitiveQuery = Object.keys(query).reduce((acc, key) => {
      const value = query[key];
      if (typeof value === "string") {
        // Use exact match for specific fields, case-insensitive regex for text search fields
        if (exactMatchFields.includes(key)) {
          acc[key] = value;
          console.log(`Exact match for ${key}:`, value);
        } else {
          acc[key] = { $regex: new RegExp(value, "i") };
          console.log(`Regex match for ${key}:`, value);
        }
      } else {
        acc[key] = value;
      }
      return acc;
    }, {} as FilterQuery<UserModel>);

    console.log("Final MongoDB query:", JSON.stringify(caseInsensitiveQuery));

    const { multiple = false } = options || {};

    if (multiple) {
      const users = await this.userRepository.searchUser(caseInsensitiveQuery, {
        multiple: true,
        populate: true,
      });

      if (!users || (Array.isArray(users) && users.length === 0)) {
        throw new AppError("No users found", 404);
      }

      // Check for pending deployments that have passed their date
      const now = new Date();

      const updates = (users as UserModel[]).map(async (user) => {
        if (
          user.role === 'student' &&
          (user.metadata?.status === 'pending' || (user.metadata?.status as any) === 'scheduled') &&
          user.metadata?.deploymentDate &&
          new Date(user.metadata.deploymentDate) <= now
        ) {
          // Update in DB
          await this.userRepository.updateUser(user._id, {
            metadata: {
              ...user.metadata,
              status: 'deployed'
            }
          });

          // Update in local object for return
          if (user.metadata) {
            user.metadata.status = 'deployed';
          }
        }
      });

      await Promise.all(updates);

      return users as UserModel[];
    } else {
      const user = await this.userRepository.searchUser(caseInsensitiveQuery);
      if (!user || Array.isArray(user)) {
        throw new AppError("User not found", 404);
      }
      return user;
    }
  }

  async assignUserToCompany(
    userId: string,
    companyId: string,
    coordinatorId: string,
    deploymentDate?: Date,
    status?: "pending" | "deployed" | "completed"
  ): Promise<UserModel | null> {
    // Check if user exists
    const user = await this.userRepository.getUser(userId);
    if (!user) {
      throw new AppError("User not found", 404);
    }

    // Check if user is a student
    if (user.role !== "student") {
      throw new AppError("Only students can be assigned to companies", 400);
    }

    const updateData: Partial<UserModel> = {
      metadata: {
        ...user.metadata,
        company: companyId as any,
        coordinator: coordinatorId as any,
        deploymentDate: deploymentDate || new Date(),
        status: status || "pending",
      },
    };

    const updatedUser = await this.userRepository.updateUser(userId, updateData);
    if (!updatedUser) {
      throw new AppError("Failed to assign user to company", 500);
    }

    return updatedUser;
  }

  async unassignUserFromCompany(userId: string): Promise<UserModel | null> {
    // Check if user exists
    const user = await this.userRepository.getUser(userId);
    if (!user) {
      throw new AppError("User not found", 404);
    }

    // Check if user is a student
    if (user.role !== "student") {
      throw new AppError("Only students can be unassigned from companies", 400);
    }

    // Check if user is assigned to a company
    if (!user.metadata?.company) {
      throw new AppError("User is not assigned to any company", 400);
    }

    // Update user to remove company assignment
    const updateData: Partial<UserModel> = {
      metadata: {
        ...user.metadata,
        company: undefined,
        deploymentDate: undefined,
        status: "pending",
      },
    };

    const updatedUser = await this.userRepository.updateUser(userId, updateData);
    if (!updatedUser) {
      throw new AppError("Failed to unassign user from company", 500);
    }

    return updatedUser;
  }

  async updateUserDeploymentStatus(
    userId: string,
    status: "pending" | "deployed" | "completed",
    deploymentDate?: Date
  ): Promise<UserModel | null> {
    // Check if user exists
    const user = await this.userRepository.getUser(userId);
    if (!user) {
      throw new AppError("User not found", 404);
    }

    // Check if user is a student
    if (user.role !== "student") {
      throw new AppError("Only student deployment status can be updated", 400);
    }

    // Check if user is assigned to a company
    if (!user.metadata?.company) {
      throw new AppError("User is not assigned to any company", 400);
    }

    // Update user deployment status
    const updateData: Partial<UserModel> = {
      metadata: {
        ...user.metadata,
        status: status,
        ...(deploymentDate && { deploymentDate: deploymentDate }), // Only update if provided
      },
    };

    const updatedUser = await this.userRepository.updateUser(userId, updateData);
    if (!updatedUser) {
      throw new AppError("Failed to update user deployment status", 500);
    }

    return updatedUser;
  }


  async updateUserLocation(userId: string, lat: number, lng: number): Promise<UserModel> {
    const updateData: Partial<UserModel> = {
      latestLocation: {
        lat,
        lng,
        timestamp: new Date()
      }
    };
    const user = await this.userRepository.updateUser(userId, updateData);
    if (!user) {
      throw new AppError("Failed to update location", 500);
    }
    return user;
  }

  async clearUserLocation(userId: string): Promise<UserModel> {
    const user = await this.userRepository.updateUser(userId, { latestLocation: null } as any);
    if (!user) {
      throw new AppError("Failed to clear location", 500);
    }
    return user;
  }
}
