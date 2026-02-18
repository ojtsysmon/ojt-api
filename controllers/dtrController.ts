import { NextFunction, Request, Response } from "express";
import { route } from "express-extract-routes";
import { requireAuthentication } from "../helpers/auth";
import { TokenPayload } from "../helpers/interface";
import { AppError } from "../middleware/errorHandler";
import { DailyTimeRecord } from "../models/dailyTimeRecordModel";
import { Company } from "../models/companyModel";
import { UserService } from "../services/userService";

interface AuthenticatedRequest extends Request {
    user?: TokenPayload;
    body: {
        coordinates?: [number, number]; // [lng, lat]
        remarks?: string;
    };
}

// hardcoded to Asia/Manila
const getStartOfManilaDayUTC = () => {
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Manila',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric'
    });
    const parts = formatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year')!.value);
    const month = parseInt(parts.find(p => p.type === 'month')!.value) - 1;
    const day = parseInt(parts.find(p => p.type === 'day')!.value);
    return new Date(Date.UTC(year, month, day) - (8 * 60 * 60 * 1000));
};

@route("/dtr")
export class DTRController {
    private userService: UserService;

    constructor() {
        this.userService = new UserService();
    }

    private isPointInPolygon(point: [number, number], polygon: number[][][]) {

        const x = point[0], y = point[1];

        let inside = false;
        const ring = polygon[0];

        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
            const xi = ring[i][0], yi = ring[i][1];
            const xj = ring[j][0], yj = ring[j][1];

            const intersect = ((yi > y) !== (yj > y))
                && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
            if (intersect) inside = !inside;
        }

        return inside;
    }

    @route.post("/time-in")
    timeIn = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            await requireAuthentication(req, res);
            const userId = (req as AuthenticatedRequest).user?.id!;
            const { coordinates, remarks } = (req as AuthenticatedRequest).body;

            const user = await this.userService.getUser(userId);
            if (!user) throw new AppError("User not found", 404);

            if (!user.metadata?.company) {
                throw new AppError("You are not assigned to any company.", 400);
            }

            const companyId = user.metadata.company;
            const companyIdStr = typeof companyId === 'object' ? (companyId as any)._id : companyId;

            const company = await Company.findById(companyIdStr);
            if (!company) throw new AppError("Company not found", 404);

            const todayStartUTC = getStartOfManilaDayUTC();

            const existingDTR = await DailyTimeRecord.findOne({
                user: userId,
                date: { $gte: todayStartUTC }
            });

            if (existingDTR && !existingDTR.timeOut) {
                throw new AppError("You have already timed in and not timed out yet.", 400);
            }
            if (existingDTR && existingDTR.timeOut) {
                throw new AppError("You have already completed your duty for today.", 400);
            }

            if (company.safeZone && company.safeZone.coordinates && company.safeZone.coordinates.length > 0) {
                if (!coordinates) {
                    throw new AppError("Location is required for Time In.", 400);
                }

                const isInside = await Company.exists({
                    _id: company._id,
                    safeZone: {
                        $geoIntersects: {
                            $geometry: {
                                type: "Point",
                                coordinates: coordinates
                            }
                        }
                    }
                });

                if (!isInside) {
                    throw new AppError("You are outside the designated Safe Zone. Please move to the company premises.", 403);
                }
            }

            const now = new Date();

            const newDTR = new DailyTimeRecord({
                user: userId,
                company: company._id,
                date: todayStartUTC,
                timeIn: now,
                timeInLocation: coordinates ? { type: 'Point', coordinates } : undefined,
                status: 'present',
                remarks
            });

            await newDTR.save();

            res.json({ message: "Time In successful", dtr: newDTR });
        } catch (error) {
            next(error);
        }
    };

    @route.post("/time-out")
    timeOut = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            await requireAuthentication(req, res);
            const userId = (req as AuthenticatedRequest).user?.id!;
            const { coordinates, remarks } = (req as AuthenticatedRequest).body;

            const todayStartUTC = getStartOfManilaDayUTC();

            const dtr = await DailyTimeRecord.findOne({
                user: userId,
                date: { $gte: todayStartUTC },
                timeOut: { $exists: false }
            });

            if (!dtr) {
                throw new AppError("No active Time In record found for today.", 404);
            }

            dtr.timeOut = new Date();
            dtr.timeOutLocation = coordinates ? { type: 'Point', coordinates } : undefined;
            if (remarks) dtr.remarks = dtr.remarks ? dtr.remarks + "\n" + remarks : remarks;

            await dtr.save();

            res.json({ message: "Time Out successful", dtr });

        } catch (error) {
            next(error);
        }
    }

    @route.get("/my-records")
    getMyRecords = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            await requireAuthentication(req, res);
            const userId = (req as AuthenticatedRequest).user?.id!;

            const records = await DailyTimeRecord.find({ user: userId }).sort({ date: -1 });
            res.json(records);
        } catch (error) {
            next(error);
        }
    }

    @route.get("/company/:companyId")
    getCompanyDTRs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            await requireAuthentication(req, res);
            const { companyId } = req.params;

            const records = await DailyTimeRecord.find({ company: companyId })
                .populate('user', 'firstName lastName middleName program metadata')
                .sort({ date: -1 });

            res.json(records);
        } catch (error) {
            next(error);
        }
    }
}
