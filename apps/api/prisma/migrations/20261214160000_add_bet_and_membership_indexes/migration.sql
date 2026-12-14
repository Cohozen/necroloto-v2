-- CreateIndex
CREATE INDEX "Bet_circleId_year_idx" ON "Bet"("circleId", "year");

-- CreateIndex
CREATE INDEX "CelebritiesOnBet_celebrityId_idx" ON "CelebritiesOnBet"("celebrityId");

-- CreateIndex
CREATE INDEX "Membership_circleId_idx" ON "Membership"("circleId");

