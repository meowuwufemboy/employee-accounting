import * as employees from '../services/employees.js';
import { recordId } from '../services/validation.js';

export async function listDepartments(_request, response) {
  response.json(await employees.listDepartments());
}

export async function listEmployees(request, response) {
  response.json(await employees.listEmployees(request.user, request.query));
}

export async function getEmployee(request, response) {
  response.json(await employees.getEmployee(recordId(request.params.id)));
}

export async function createEmployee(request, response) {
  response.status(201).json(await employees.createEmployee(request.body));
}

export async function updateEmployee(request, response) {
  response.json(await employees.updateEmployee(recordId(request.params.id), request.body));
}

export async function deleteEmployee(request, response) {
  response.json(await employees.deleteEmployee(recordId(request.params.id)));
}
