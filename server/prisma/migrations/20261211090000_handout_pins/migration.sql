-- CreateTable
CREATE TABLE "HandoutPin" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "handoutId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HandoutPin_handoutId_fkey" FOREIGN KEY ("handoutId") REFERENCES "Handout" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HandoutPin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "HandoutPin_handoutId_userId_key" ON "HandoutPin"("handoutId", "userId");

