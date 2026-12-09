import { Router } from 'express';
import * as accounts from '../controllers/accounts.js';
import * as employees from '../controllers/employees.js';
import * as leaveRequests from '../controllers/leave-requests.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const apiRouter = Router();
const admin = requireRole('admin');
const employee = requireRole('user');

apiRouter.post('/auth/register', accounts.register);
apiRouter.post('/auth/login', accounts.login);
apiRouter.get('/me', requireAuth, accounts.getProfile);
apiRouter.get('/departments', requireAuth, employees.listDepartments);
apiRouter.get('/employees', requireAuth, employees.listEmployees);
apiRouter.post('/employees', requireAuth, admin, employees.createEmployee);
apiRouter.get('/employees/:id', requireAuth, admin, employees.getEmployee);
apiRouter.patch('/employees/:id', requireAuth, admin, employees.updateEmployee);
apiRouter.delete('/employees/:id', requireAuth, admin, employees.deleteEmployee);
apiRouter.get('/leave-requests', requireAuth, leaveRequests.listLeaveRequests);
apiRouter.post('/leave-requests', requireAuth, employee, leaveRequests.createLeaveRequest);
apiRouter.patch('/leave-requests/:id/decision', requireAuth, admin, leaveRequests.reviewLeaveRequest);
