import * as accounts from '../services/accounts.js';

export async function register(request, response) {
  response.status(201).json({ user: await accounts.register(request.body) });
}

export async function login(request, response) {
  response.json(await accounts.login(request.body));
}

export async function getProfile(request, response) {
  response.json(await accounts.getProfile(request.user));
}
