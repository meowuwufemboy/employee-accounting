import * as leaveRequests from '../services/leave-requests.js';
import { recordId } from '../services/validation.js';

export async function listLeaveRequests(request, response) {
  response.json(await leaveRequests.listLeaveRequests(request.user));
}

export async function createLeaveRequest(request, response) {
  response.status(201).json(await leaveRequests.createLeaveRequest(request.user, request.body));
}

export async function reviewLeaveRequest(request, response) {
  const id = recordId(request.params.id);
  response.json(await leaveRequests.reviewLeaveRequest(request.user, id, request.body));
}
