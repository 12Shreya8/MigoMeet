import { clerkClient, getAuth } from "@clerk/express"
import {sql} from "../config/db.js"
import { upsertUser } from "../services/userSync.js"

export const protect = async (req, res, next)=>{
    const auth = getAuth(req);
    const userId = auth?.userId || req.auth?.userId;

    if(!userId){
        return res.status(401).json({ error: "Not authorized, authentication required"});
    }

    req.user = {id: userId};

    const userActivePlan = auth.has({plan: "premium"}) ? "premium" : "free";

    let users = await sql`SELECT name, plan FROM users WHERE id = ${userId}`

    // Clerk user.created webhooks may arrive after the first authenticated API request.
    // Ensure the local user exists before routes write rows with a users foreign key.
    if(users.length === 0){
        const clerkUser = await clerkClient.users.getUser(userId);
        await upsertUser({
            id: clerkUser.id,
            name: [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") || clerkUser.username || "User",
            email: clerkUser.primaryEmailAddress?.emailAddress,
            image: clerkUser.imageUrl,
        });
        users = await sql`SELECT name, plan FROM users WHERE id = ${userId}`;
    }

    const userPlan = users[0]?.plan;

    if(userActivePlan !== userPlan){
        await sql`UPDATE users SET plan = ${userActivePlan} WHERE id=${userId}`;
    }

    next()
}
