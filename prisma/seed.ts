import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { LIFECHART_DEFAULT_PRODUCTS } from "../src/lib/lifechart-catalog";

const prisma = new PrismaClient();

async function main() {
  const existingUsers = await prisma.user.count();
  if (existingUsers > 0) {
    console.log("Database already seeded. Skipping.");
    return;
  }

  const passwordHash = await bcrypt.hash("Demo@123", 10);

  await prisma.user.create({
    data: {
      name: "Alex Morgan (Manager)",
      email: "manager@metaleads.local",
      passwordHash,
      role: "MANAGER",
      isActive: true,
    },
  });

  await prisma.user.create({
    data: {
      name: "Riya Kapoor",
      email: "riya@metaleads.local",
      passwordHash,
      role: "AGENT",
      isActive: true,
    },
  });

  await prisma.user.create({
    data: {
      name: "Arjun Malhotra",
      email: "arjun@metaleads.local",
      passwordHash,
      role: "AGENT",
      isActive: true,
    },
  });

  await prisma.user.create({
    data: {
      name: "Meera Joshi",
      email: "meera@metaleads.local",
      passwordHash,
      role: "AGENT",
      isActive: true,
    },
  });

  await prisma.gmailConnection.create({
    data: {
      id: 1,
      searchQuery:
        'from:facebookmail.com OR from:privyr.com OR subject:"New lead" OR subject:"Assigned Lead"',
    },
  });

  await prisma.distributionState.upsert({
    where: { id: 1 },
    update: { lastAssignedUserId: null },
    create: { id: 1, lastAssignedUserId: null },
  });

  for (const item of LIFECHART_DEFAULT_PRODUCTS) {
    await prisma.product.upsert({
      where: { handle: item.handle },
      update: {
        title: item.title,
        productType: item.productType,
        price: item.price,
      },
      create: {
        id: item.id,
        title: item.title,
        handle: item.handle,
        productType: item.productType,
        price: item.price,
      },
    });
  }

  console.log("Seeded Meta Leads CRM accounts and LifeChart product catalog.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
