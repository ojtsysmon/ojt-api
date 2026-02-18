import { NextFunction, Request, Response } from "express";
import { route } from "express-extract-routes";
import { requireAuthentication } from "../helpers/auth";
import { TokenPayload } from "../helpers/interface";
import { AppError } from "../middleware/errorHandler";
import { upload } from "../middleware/multer";
import { UseMiddleware } from "../middleware/useMiddleware";
import { CloudinaryService } from "../services/cloudinaryService";
import { TaskService } from "../services/taskService";
import { EmailService } from "../services/emailService";
import { UserService } from "../services/userService";

interface AuthenticatedRequest extends Request {
  user?: TokenPayload;
}

@route("/task")
export class TaskController {
  private taskService: TaskService;
  private cloudinaryService: CloudinaryService;
  private emailService: EmailService;
  private userService: UserService;

  constructor() {
    this.taskService = new TaskService();
    this.cloudinaryService = new CloudinaryService();
    this.emailService = new EmailService();
    this.userService = new UserService();
  }

  @route.post("/")
  createAndUploadFiles = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      // Manual middleware execution for file upload
      await new Promise<void>((resolve, reject) => {
        upload.array("files", 10)(req, res, (err: any) => {
          if (err) reject(err);
          else resolve();
        });
      });

      const documents: string[] = [];
      if (req.files && Array.isArray(req.files) && req.files.length > 0) {
        for (const file of req.files) {
          const task = await this.cloudinaryService.uploadFile(file, "task-documents");
          documents.push(task);
        }
      }

      // Create new task with or without uploaded files
      const documentData = {
        title: req.body.title,
        description: req.body.description,
        dueDate: req.body.dueDate,
        createdBy: req.user!.id as any,
        assignedTo: req.body.assignedTo,
        submissionProofUrl: documents,
        status: "pending" as const,
      };

      const task = await this.taskService.createTask(documentData);

      // Send notifications to assigned students
      if (req.body.assignedTo && Array.isArray(req.body.assignedTo)) {
        for (const studentId of req.body.assignedTo) {
          try {
            // Inefficient to fetch one by one but acceptable for MVP with small classes
            const user = await this.userService.getUser(studentId);
            if (user && user.email) {
              this.emailService.sendTaskAssignmentNotification(
                user.email,
                req.body.title,
                req.body.description,
                req.body.dueDate,
                `${req.user!.firstName} ${req.user!.lastName}`
              ).catch(console.error);
            }
          } catch (e) {
            console.error(`Failed to notify student ${studentId}`, e);
          }
        }
      }

      res.json(task);
    } catch (error) {
      next(error);
    }
  };

  @route.get("/:id")
  getTask = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      const task: any = await this.taskService.getTask(req.params.id);

      // Process all task URLs to ensure PDFs are publicly accessible
      if (task) {
        // Process submissionProofUrl (task attachments)
        if (task.submissionProofUrl && Array.isArray(task.submissionProofUrl)) {
          task.submissionProofUrl = task.submissionProofUrl.map((url: string) =>
            this.cloudinaryService.getPublicDownloadUrl(url)
          );
        }

        // Process submission files (student submissions)
        if (task.submissions && Array.isArray(task.submissions)) {
          task.submissions = task.submissions.map((submission: any) => {
            if (submission.files && Array.isArray(submission.files)) {
              submission.files = submission.files.map((url: string) =>
                this.cloudinaryService.getPublicDownloadUrl(url)
              );
            }
            return submission;
          });
        }
      }

      res.json(task);
    } catch (error) {
      next(error);
    }
  };

  @route.get("/")
  getTasks = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      const user = (req as any).user;
      let program: string | undefined;

      if (user && user.role === 'coordinator') {
        program = user.program;
      }

      const tasks = await this.taskService.getTasks(program);

      // Process all task URLs to ensure PDFs are publicly accessible
      const processedTasks = tasks.map((task: any) => {
        // Process submissionProofUrl (task attachments)
        if (task.submissionProofUrl && Array.isArray(task.submissionProofUrl)) {
          task.submissionProofUrl = task.submissionProofUrl.map((url: string) =>
            this.cloudinaryService.getPublicDownloadUrl(url)
          );
        }

        // Process submission files (student submissions)
        if (task.submissions && Array.isArray(task.submissions)) {
          task.submissions = task.submissions.map((submission: any) => {
            if (submission.files && Array.isArray(submission.files)) {
              submission.files = submission.files.map((url: string) =>
                this.cloudinaryService.getPublicDownloadUrl(url)
              );
            }
            return submission;
          });
        }

        return task;
      });

      res.json(processedTasks);
    } catch (error) {
      next(error);
    }
  };

  @route.get("/student/:studentId")
  getTasksByStudentId = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      const tasks = await this.taskService.getTasksByStudentId(req.params.studentId);

      // Process all task URLs to ensure PDFs are publicly accessible
      const processedTasks = tasks.map((task: any) => {
        // Process submissionProofUrl (task attachments)
        if (task.submissionProofUrl && Array.isArray(task.submissionProofUrl)) {
          task.submissionProofUrl = task.submissionProofUrl.map((url: string) =>
            this.cloudinaryService.getPublicDownloadUrl(url)
          );
        }

        // Process submission files (student submissions)
        if (task.submissions && Array.isArray(task.submissions)) {
          task.submissions = task.submissions.map((submission: any) => {
            if (submission.files && Array.isArray(submission.files)) {
              submission.files = submission.files.map((url: string) =>
                this.cloudinaryService.getPublicDownloadUrl(url)
              );
            }
            return submission;
          });
        }

        return task;
      });

      res.json(processedTasks);
    } catch (error) {
      next(error);
    }
  };

  @route.patch("/")
  updateTask = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      const task = await this.taskService.updateTask(req.body);

      // Send status update notification if status changed
      if (req.body.status && req.body._id) {
        try {
          const updatedTask = await this.taskService.getTask(req.body._id);
          if (updatedTask && updatedTask.assignedTo) {
            const assignedTo = updatedTask.assignedTo as any;
            for (const studentId of assignedTo) {
              const user = await this.userService.getUser(studentId as any); // assignedTo might be populated or ObjectId
              if (user && user.email) {
                this.emailService.sendTaskStatusUpdateNotification(
                  user.email,
                  updatedTask.title,
                  req.body.status
                ).catch(console.error);
              }
            }
          }
        } catch (e) {
          console.error("Failed to send task status update email", e);
        }
      }

      res.json(task);
    } catch (error) {
      next(error);
    }
  };

  @route.delete("/:id")
  deleteTask = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      await this.taskService.deleteTask(req.params.id);
      res.send("Data deleted successfully");
    } catch (error) {
      next(error);
    }
  };

  @route.post("/search")
  search = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      const task = await this.taskService.searchTask(req.body);
      res.json(task);
    } catch (error) {
      next(error);
    }
  };

  @route.post("/add-files/:id")
  addFilesToSubmissionProof = async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      // Manual middleware execution for file upload
      await new Promise<void>((resolve, reject) => {
        upload.array("files", 10)(req, res, (err: any) => {
          if (err) reject(err);
          else resolve();
        });
      });

      if (!req.files || !Array.isArray(req.files) || req.files.length === 0) {
        throw new AppError("Please upload at least one file", 400);
      }

      // Upload all files to Cloudinary
      const documents: string[] = [];
      for (const file of req.files) {
        const task = await this.cloudinaryService.uploadFile(file, "task-documents");
        documents.push(task);
      }

      // Pass the user ID (student) to the service
      const task = await this.taskService.addFilesToSubmissionProof(req.params.id, documents, req.user?.id);
      res.json(task);
    } catch (error) {
      next(error);
    }
  };

  @route.post("/remove-files/:id")
  removeFilesToSubmissionProof = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // Require authentication for this endpoint
      await requireAuthentication(req, res);

      const { documents } = req.body;
      if (!documents || !Array.isArray(documents) || documents.length === 0) {
        throw new AppError("File URLs array is required", 400);
      }

      const task = await this.taskService.removeFilesToSubmissionProof(req.params.id, documents);
      res.json(task);
    } catch (error) {
      next(error);
    }
  };

  @route.patch("/submission/approve")
  async approveSubmission(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await requireAuthentication(req, res);
      const { taskId, studentId, remarks } = req.body;

      // Check permissions
      // const user = (req as any).user;
      // if (!["coordinator", "admin"].includes(user.role)) ...

      const task = await this.taskService.approveSubmission(taskId, studentId, remarks);

      // Notify student
      const user = await this.userService.getUser(studentId);
      if (user && user.email && task) {
        this.emailService.sendTaskStatusUpdateNotification(
          user.email,
          task.title,
          "approved"
        ).catch(console.error);
      }

      res.json(task);
    } catch (error) {
      next(error);
    }
  }

  @route.patch("/submission/reject")
  async rejectSubmission(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await requireAuthentication(req, res);
      const { taskId, studentId, remarks } = req.body;

      const task = await this.taskService.rejectSubmission(taskId, studentId, remarks);

      // Notify student
      const user = await this.userService.getUser(studentId);
      if (user && user.email && task) {
        // We send "rejected" (or "returned for revision") status in email so they know, even if DB says pending
        this.emailService.sendTaskStatusUpdateNotification(
          user.email,
          task.title,
          "returned for revision", // Custom status text for clarity
          remarks // Pass remarks here
        ).catch(console.error);
      }

      res.json(task);
    } catch (error) {
      next(error);
    }
  }
}
