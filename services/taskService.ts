import { FilterQuery } from "mongoose";
import { AppError } from "../middleware/errorHandler";
import { TaskModel } from "../models/taskModel";
import { TaskRepository } from "../repositories/taskRepository";

import { CloudinaryService } from "../services/cloudinaryService";

export class TaskService {
  private taskRepository: TaskRepository;
  private cloudinaryService: CloudinaryService;

  constructor() {
    this.taskRepository = new TaskRepository();
    this.cloudinaryService = new CloudinaryService();
  }

  async getTask(id: string): Promise<TaskModel | null> {
    const task = await this.taskRepository.getTask(id);
    if (!task) {
      throw new AppError("Task not found", 404);
    }
    return task;
  }

  async getTasks(program?: string): Promise<TaskModel[]> {
    return this.taskRepository.getTasks(program);
  }

  async getTasksByStudentId(studentId: string): Promise<TaskModel[]> {
    if (!studentId) {
      throw new AppError("Student ID is required", 400);
    }
    return this.taskRepository.getTasksByStudentId(studentId);
  }

  async createTask(data: Partial<TaskModel>) {
    if (!data) {
      throw new AppError("Tasks data are required", 400);
    }

    return await this.taskRepository.createTask(data);
  }

  async updateTask(updateData: Partial<TaskModel>): Promise<TaskModel | null> {
    if (!updateData._id) {
      throw new AppError("Task ID is required", 400);
    }

    // Check if task exists first
    const existingTask = await this.taskRepository.getTask(updateData._id);
    if (!existingTask) {
      throw new AppError("Task not found", 404);
    }

    // Validate status if it's being updated
    if (updateData.status && !["pending", "completed"].includes(updateData.status)) {
      throw new AppError("Invalid status value", 400);
    }

    const task = await this.taskRepository.updateTask(updateData._id, updateData);
    return task;
  }

  async deleteTask(id: string): Promise<TaskModel | null> {
    const task = await this.taskRepository.deleteTask(id);
    if (!task) {
      throw new AppError("Task not found", 404);
    }
    return task;
  }

  async addFilesToSubmissionProof(id: string, documents: string[], studentId?: string): Promise<TaskModel | null> {
    if (!id) {
      throw new AppError("Task ID is required", 400);
    }
    if (!documents || documents.length === 0) {
      throw new AppError("Documents are required", 400);
    }

    // Check if task exists first
    const existingTask = await this.taskRepository.getTask(id);
    if (!existingTask) {
      throw new AppError("Task not found", 404);
    }

    return await this.taskRepository.addFilesToSubmissionProof(id, documents, studentId);
  }

  async removeFilesToSubmissionProof(id: string, documents: string[]): Promise<TaskModel | null> {
    if (!id) {
      throw new AppError("Task ID is required", 400);
    }
    if (!documents || documents.length === 0) {
      throw new AppError("Documents are required", 400);
    }

    // Check if task exists first
    const existingTask = await this.taskRepository.getTask(id);
    if (!existingTask) {
      throw new AppError("Task not found", 404);
    }

    return await this.taskRepository.removeFilesToSubmissionProof(id, documents);
  }

  async searchTask(query: FilterQuery<TaskModel>): Promise<TaskModel | null> {
    const caseInsensitiveQuery = Object.keys(query).reduce((acc, key) => {
      const value = query[key];
      if (typeof value === "string") {
        acc[key] = { $regex: new RegExp(value, "i") };
      } else {
        acc[key] = value;
      }
      return acc;
    }, {} as FilterQuery<TaskModel>);

    const task = await this.taskRepository.searchTask(caseInsensitiveQuery);
    if (!task) {
      throw new AppError("Task not found", 404);
    }
    return task;
  }

  async approveSubmission(taskId: string, studentId: string, remarks?: string): Promise<TaskModel | null> {
    if (!taskId || !studentId) {
      throw new AppError("Task ID and Student ID are required", 400);
    }

    const task = await this.taskRepository.updateSubmissionStatus(taskId, studentId, "approved", remarks);
    if (!task) {
      throw new AppError("Task or submission not found", 404);
    }

    // Check if all assigned students have been approved
    // We need to fetch the task again or use the returned 'task' if it has the updated data (it sends new: true)

    // logic: ensure every student in assignedTo has a submission with status "approved"
    if (task.assignedTo && task.assignedTo.length > 0) {
      const allApproved = task.assignedTo.every((assignedStudentId: any) => {
        // assignedStudentId might be an ID or an object depending on population (findById usually doesn't populate unless specified in repo, but double check)
        // In this method we used updateSubmissionStatus which uses findOneAndUpdate. 
        // We should just check the ID string comparison.
        const idStr = assignedStudentId.toString();

        const submission = task.submissions.find(s =>
          (s.student as any).toString() === idStr
        );

        return submission && submission.status === 'approved';
      });

      if (allApproved) {
        // Update task status to completed
        const completedTask = await this.taskRepository.updateTask(taskId, { status: "completed" });
        return completedTask;
      }
    }

    return task;
  }

  async rejectSubmission(taskId: string, studentId: string, remarks: string): Promise<TaskModel | null> {
    if (!taskId || !studentId) {
      throw new AppError("Task ID and Student ID are required", 400);
    }
    if (!remarks) {
      throw new AppError("Remarks are required for rejection", 400);
    }

    // 1. Get the task to find the submission keys/files
    const existingTask = await this.taskRepository.getTask(taskId);
    if (!existingTask) {
      throw new AppError("Task not found", 404);
    }

    // 2. Find the student's submission
    // Note: assignedTo or submissions.student are typically ObjIds. We need robust check.
    const submission = existingTask.submissions.find(s =>
      s.student.toString() === studentId.toString() ||
      (s.student as any)._id?.toString() === studentId.toString()
    );

    // 3. Delete files from Cloudinary
    if (submission && submission.files && submission.files.length > 0) {
      for (const fileUrl of submission.files) {
        await this.cloudinaryService.deleteFileFromUrl(fileUrl);
      }
    }

    // 4. Reset submission in DB (clear files, set pending, set remarks)
    const task = await this.taskRepository.resetSubmission(taskId, studentId, remarks);

    if (!task) {
      throw new AppError("Task or submission not found", 404);
    }
    return task;
  }
}
