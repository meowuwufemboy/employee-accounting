BEGIN;

-- The previous schema did not record the author. Keep old requests available to administrators.
ALTER TABLE "LeaveRequest" ADD COLUMN "requestedById" INTEGER;

ALTER TABLE "LeaveRequest"
    ADD CONSTRAINT "LeaveRequest_requestedById_fkey"
    FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "LeaveRequest_requestedById_createdAt_idx" ON "LeaveRequest"("requestedById", "createdAt");

COMMIT;
