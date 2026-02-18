import { Task, TaskModel } from "../models/taskModel";
import { FilterQuery, UpdateQuery } from "mongoose";

// Purpose: This file is responsible for handling all the database operations related to the task model.
export class TaskRepository {
  // This method returns a task in the database that matches the id.
  async getTask(id: string): Promise<TaskModel | null> {
    return Task.findById(id);
  }

  // This method returns all the task in the database.
  // This method returns all the task in the database, optionally filtered by program for coordinators
  async getTasks(program?: string): Promise<TaskModel[]> {
    let query: any = {};

    // If program is specified, we need to filter tasks where assigned students match the program
    // This is tricky because assignedTo is an array of ObjectIds. 
    // We can fetch all tasks and filter in memory (easier) or use complex aggregation.
    // Given the scale, in-memory filtering after populate is acceptable.

    let tasks = await Task.find(query)
      .populate("createdBy", "firstName lastName email")
      .populate("assignedTo", "firstName lastName email program")
      .populate("submissions.student", "firstName lastName email program avatar");

    if (program) {
      // Filter tasks where at least one assigned student is in the program
      // OR filter tasks created by this coordinator? 
      // Requirement: "nakikita rin ni bsba coordinator yung mga ni upload na task ng BSIT student dapat mga bsba student lang"
      // This implies visibility of TASKS should be limited. 
      // If a task is assigned to BSIT students, BSBA coord shouldn't see it?
      // Or maybe checks who created it? 
      // Let's filter by the program of the users assigned to it.

      tasks = tasks.filter((task: any) => {
        // If no one assigned, maybe check creator? 
        // If assignedTo has users, check if ANY match the program (or ALL?)
        // Usually, tasks are created for a specific program section.
        if (task.assignedTo && task.assignedTo.length > 0) {
          return task.assignedTo.some((student: any) => student.program === program);
        }
        // If no students assigned yet, check if creator has the same program?
        // This might be tricky if creator is not populated with program. 
        // But for now focus on assigned students.
        return false;
      });
    }

    return tasks;
  }

  // This method returns all tasks for a specific student.
  async getTasksByStudentId(studentId: string): Promise<TaskModel[]> {
    return Task.find({ assignedTo: studentId }).populate("submissions.student", "firstName lastName email program avatar");
  }

  // This method creates a new task in the database.
  async createTask(data: Partial<TaskModel>): Promise<TaskModel> {
    return Task.create(data);
  }

  // This method updates a task in the database.
  async updateTask(id: string, data: Partial<TaskModel>): Promise<TaskModel | null> {
    return Task.findByIdAndUpdate(id, data, { new: true });
  }

  // This method deletes a task from the database.
  async deleteTask(id: string): Promise<TaskModel | null> {
    return Task.findByIdAndDelete(id);
  }

  // This method searches for a task in the database that matches the query object.
  async searchTask(query: FilterQuery<TaskModel>): Promise<TaskModel | null> {
    return Task.findOne(query);
  }

  // This method adds file URLs to the student's submission in the task (creates new or updates existing)
  async addFilesToSubmissionProof(id: string, documents: string[], studentId?: string): Promise<TaskModel | null> {
    if (!studentId) {
      // Fallback for legacy behavior (or error out if strictly enforcing)
      return Task.findByIdAndUpdate(
        id,
        { $addToSet: { submissionProofUrl: { $each: documents } } },
        { new: true }
      );
    }

    // Check if the student already has a submission entry
    const task = await Task.findOne({ _id: id, "submissions.student": studentId });

    if (task) {
      // Update existing submission
      return Task.findOneAndUpdate(
        { _id: id, "submissions.student": studentId },
        {
          $addToSet: { "submissions.$.files": { $each: documents } },
          $set: { "submissions.$.submittedAt": new Date() } // Update timestamp
        },
        { new: true }
      );
    } else {
      // Create new submission entry
      return Task.findByIdAndUpdate(
        id,
        {
          $push: {
            submissions: {
              student: studentId,
              files: documents,
              submittedAt: new Date()
            }
          }
        },
        { new: true }
      );
    }
  }

  // This method removes specific file URLs from the task's documents array
  async removeFilesToSubmissionProof(id: string, documents: string[]): Promise<TaskModel | null> {
    return Task.findByIdAndUpdate(
      id,
      { $pullAll: { submissionProofUrl: documents } },
      { new: true }
    );
  }

  async searchAndUpdate(
    query: FilterQuery<TaskModel>,
    update?: UpdateQuery<TaskModel>,
    options?: { multi?: boolean }
  ): Promise<TaskModel | null | { modifiedCount: number }> {
    if (!update) {
      return Task.findOne(query);
    }

    if (options?.multi) {
      const result = await Task.updateMany(query, update);
      return { modifiedCount: result.modifiedCount };
    }

    return Task.findOneAndUpdate(query, update, { new: true });
  }
  async removeStudentFromTasks(studentId: string): Promise<void> {
    // Remove from assignedTo array
    await Task.updateMany(
      { assignedTo: studentId },
      { $pull: { assignedTo: studentId } }
    );
    // Remove from submissions array where student matches
    await Task.updateMany(
      { "submissions.student": studentId },
      { $pull: { submissions: { student: studentId } } }
    );
  }

  async updateSubmissionStatus(
    taskId: string,
    studentId: string,
    status: "pending" | "approved" | "rejected",
    remarks?: string
  ): Promise<TaskModel | null> {
    return Task.findOneAndUpdate(
      { _id: taskId, "submissions.student": studentId },
      {
        $set: {
          "submissions.$.status": status,
          "submissions.$.remarks": remarks || ""
        }
      },
      { new: true }
    );
  }
  async resetSubmission(
    taskId: string,
    studentId: string,
    remarks: string
  ): Promise<TaskModel | null> {
    return Task.findOneAndUpdate(
      { _id: taskId, "submissions.student": studentId },
      {
        $set: {
          "submissions.$.files": [],
          "submissions.$.status": "pending",
          "submissions.$.remarks": remarks || ""
        }
      },
      { new: true }
    );
  }
}
