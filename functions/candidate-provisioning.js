/** Idempotent Auth + Firestore provisioning coordinator. */
export async function provisionCandidateAccount(deps, input) {
  let user;
  let repaired = false;
  try {
    user = await deps.findUserByEmail(input.email);
    if (await deps.profileExists(user.uid)) {
      const error = new Error('candidate-already-exists');
      error.code = 'already-exists';
      throw error;
    }
    await deps.updateUser(user.uid, { password: input.password });
    repaired = true;
  } catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
    user = await deps.createUser({ email: input.email, password: input.password });
  }
  await deps.writeCandidateAndActivation({ ...input, uid: user.uid });
  return { uid: user.uid, repaired };
}
