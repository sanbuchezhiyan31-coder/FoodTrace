import "dotenv/config";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { db } from "./db.js";
import { auth, allow } from "./middleware.js";

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173" }));
app.use(express.json());

const sign = (user) => jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET || "dev-only-secret-change-me", { expiresIn: "7d" });
const cleanUser = ({id,name,email,role}) => ({id,name,email,role});

app.get("/api/health", (_req,res) => res.json({ status:"ok", app:"FoodTrace API" }));

app.post("/api/auth/register", async (req,res) => {
  try {
    const {name,email,password,role="customer"} = req.body;
    if (!name || !email || !password || password.length < 8) return res.status(400).json({error:"Name, email and password (8+ characters) are required"});
    if (!["customer","farmer"].includes(role)) return res.status(400).json({error:"Invalid registration role"});
    const hash = await bcrypt.hash(password,10);
    const result = await db.run("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)",name,email.toLowerCase(),hash,role);
    if (role === "farmer") await db.run("INSERT INTO farmer_profiles(user_id,rating) VALUES(?,3)",result.lastID);
    const user = await db.get("SELECT id,name,email,role FROM users WHERE id=?",result.lastID);
    res.status(201).json({token:sign(user),user});
  } catch (e) {
    res.status(400).json({error:e.message.includes("UNIQUE") ? "Email already registered" : "Could not register"});
  }
});

app.post("/api/auth/login", async (req,res) => {
  const user = await db.get("SELECT * FROM users WHERE email=?",String(req.body.email || "").toLowerCase());
  if (!user || !(await bcrypt.compare(req.body.password || "",user.password_hash))) return res.status(401).json({error:"Invalid email or password"});
  const safe = cleanUser(user);
  res.json({token:sign(safe),user:safe});
});

app.get("/api/auth/me",auth,(req,res)=>res.json({user:req.user}));

app.get("/api/products",async(req,res)=>{
  const rows = await db.all(`
    SELECT p.*,u.name AS farmer_name,fp.rating AS farmer_rating
    FROM products p JOIN users u ON u.id=p.farmer_id
    LEFT JOIN farmer_profiles fp ON fp.user_id=u.id
    WHERE p.is_active=1 ORDER BY p.created_at DESC`);
  res.json(rows);
});

app.post("/api/products",auth,allow("farmer"),async(req,res)=>{
  const {name,description,category,price,quantity,origin,image_url} = req.body;
  if(!name || !Number.isFinite(Number(price)) || Number(price)<0 || !Number.isInteger(Number(quantity)) || Number(quantity)<0)
    return res.status(400).json({error:"Valid name, non-negative price and whole-number quantity are required"});
  const result=await db.run("INSERT INTO products(farmer_id,name,description,category,price,quantity,origin,image_url) VALUES(?,?,?,?,?,?,?,?)",
    req.user.id,name,description||"",category||"",Number(price),Number(quantity),origin||"",image_url||"");
  res.status(201).json(await db.get("SELECT * FROM products WHERE id=?",result.lastID));
});

app.delete("/api/products/:id",auth,async(req,res)=>{
  const product=await db.get("SELECT * FROM products WHERE id=?",req.params.id);
  if(!product) return res.status(404).json({error:"Product not found"});
  if(req.user.role!=="admin" && !(req.user.role==="farmer" && product.farmer_id===req.user.id)) return res.status(403).json({error:"Forbidden"});
  await db.run("UPDATE products SET is_active=0 WHERE id=?",product.id);
  res.json({message:"Product removed"});
});

app.get("/api/farmers",async(_req,res)=>{
  res.json(await db.all(`SELECT u.id,u.name,fp.rating,fp.rating_updated_at,
    (SELECT COUNT(*) FROM products p WHERE p.farmer_id=u.id AND p.is_active=1) AS product_count
    FROM users u JOIN farmer_profiles fp ON fp.user_id=u.id WHERE u.role='farmer' ORDER BY fp.rating DESC`));
});

app.post("/api/reports",auth,allow("customer"),async(req,res)=>{
  const {farmer_id,order_id,reason,details}=req.body;
  if(!farmer_id || !reason || !details) return res.status(400).json({error:"Farmer, reason and details are required"});
  const farmer=await db.get("SELECT id FROM users WHERE id=? AND role='farmer'",farmer_id);
  if(!farmer) return res.status(404).json({error:"Farmer not found"});
  if(order_id){
    const order=await db.get("SELECT id FROM orders WHERE id=? AND customer_id=? AND farmer_id=?",order_id,req.user.id,farmer_id);
    if(!order) return res.status(400).json({error:"Order does not belong to this customer and farmer"});
  }
  const result=await db.run("INSERT INTO customer_reports(customer_id,farmer_id,order_id,reason,details) VALUES(?,?,?,?,?)",
    req.user.id,farmer_id,order_id||null,reason,details);
  res.status(201).json(await db.get("SELECT * FROM customer_reports WHERE id=?",result.lastID));
});

app.get("/api/reports/mine",auth,allow("customer"),async(req,res)=>{
  res.json(await db.all("SELECT r.*,u.name AS farmer_name FROM customer_reports r JOIN users u ON u.id=r.farmer_id WHERE r.customer_id=? ORDER BY r.created_at DESC",req.user.id));
});

app.get("/api/admin/overview",auth,allow("admin"),async(_req,res)=>{
  const [users,products,reports,penalties]=await Promise.all([
    db.get("SELECT COUNT(*) AS total, SUM(role='farmer') AS farmers, SUM(role='customer') AS customers FROM users"),
    db.get("SELECT COUNT(*) AS total FROM products WHERE is_active=1"),
    db.get("SELECT COUNT(*) AS pending FROM customer_reports WHERE status='pending'"),
    db.get("SELECT COALESCE(SUM(amount),0) AS total, SUM(status='unpaid') AS unpaid_count FROM penalties")
  ]);
  res.json({users,products,reports,penalties});
});

app.get("/api/admin/users",auth,allow("admin"),async(_req,res)=>{
  res.json(await db.all("SELECT id,name,email,role,created_at FROM users ORDER BY created_at DESC"));
});
app.get("/api/admin/products",auth,allow("admin"),async(_req,res)=>{
  res.json(await db.all("SELECT p.*,u.name AS farmer_name FROM products p JOIN users u ON u.id=p.farmer_id ORDER BY p.created_at DESC"));
});
app.get("/api/admin/reports",auth,allow("admin"),async(_req,res)=>{
  res.json(await db.all(`SELECT r.*,c.name AS customer_name,f.name AS farmer_name,fp.rating AS current_rating
    FROM customer_reports r JOIN users c ON c.id=r.customer_id JOIN users f ON f.id=r.farmer_id
    LEFT JOIN farmer_profiles fp ON fp.user_id=f.id ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.created_at DESC`));
});
app.get("/api/admin/penalties",auth,allow("admin"),async(_req,res)=>{
  res.json(await db.all(`SELECT p.*,u.name AS farmer_name FROM penalties p JOIN users u ON u.id=p.farmer_id ORDER BY p.created_at DESC`));
});

app.patch("/api/admin/farmers/:id/rating",auth,allow("admin"),async(req,res)=>{
  const rating=Number(req.body.rating);
  if(!Number.isFinite(rating)||rating<0||rating>5) return res.status(400).json({error:"Rating must be between 0 and 5"});
  const farmer=await db.get("SELECT id FROM users WHERE id=? AND role='farmer'",req.params.id);
  if(!farmer) return res.status(404).json({error:"Farmer not found"});
  const previous=await db.get("SELECT rating FROM farmer_profiles WHERE user_id=?",farmer.id);
  await db.run("UPDATE farmer_profiles SET rating=?,rating_updated_at=CURRENT_TIMESTAMP WHERE user_id=?",rating,farmer.id);
  await db.run("INSERT INTO admin_actions(admin_id,action,target_type,target_id,details) VALUES(?,?,?,?,?)",
    req.user.id,"rating_updated","farmer",farmer.id,`Rating changed from ${previous.rating} to ${rating}`);
  res.json({farmer_id:farmer.id,old_rating:previous.rating,new_rating:rating});
});

app.post("/api/admin/reports/:id/review",auth,allow("admin"),async(req,res)=>{
  const {decision,admin_note="",new_rating}=req.body;
  if(!["verified","rejected"].includes(decision)) return res.status(400).json({error:"Decision must be verified or rejected"});
  const report=await db.get("SELECT * FROM customer_reports WHERE id=?",req.params.id);
  if(!report) return res.status(404).json({error:"Report not found"});
  if(report.status!=="pending") return res.status(409).json({error:"Report has already been reviewed"});
  let oldRating=null, finalRating=null, penalty=null;
  await db.run("BEGIN IMMEDIATE");
  try {
    if(decision==="verified"){
      const profile=await db.get("SELECT rating FROM farmer_profiles WHERE user_id=?",report.farmer_id);
      oldRating=profile.rating;
      finalRating=(new_rating===undefined || new_rating===null || new_rating==="") ? oldRating : Number(new_rating);
      if(!Number.isFinite(finalRating)||finalRating<0||finalRating>5) throw new Error("New rating must be between 0 and 5");
      if(finalRating>oldRating) throw new Error("A verified complaint review cannot increase the rating");
      await db.run("UPDATE farmer_profiles SET rating=?,rating_updated_at=CURRENT_TIMESTAMP WHERE user_id=?",finalRating,report.farmer_id);
      if(finalRating<oldRating){
        const month=new Date().toISOString().slice(0,7);
        const earnings=await db.get(`SELECT COALESCE(SUM(total_amount),0) AS total FROM orders
          WHERE farmer_id=? AND status='completed' AND strftime('%Y-%m',created_at)=?`,report.farmer_id,month);
        const amount=Math.round((Number(earnings.total)*0.05+Number.EPSILON)*100)/100;
        const result=await db.run(`INSERT INTO penalties(report_id,farmer_id,earnings_month,eligible_earnings,rate,amount)
          VALUES(?,?,?,?,0.05,?)`,report.id,report.farmer_id,month,earnings.total,amount);
        penalty=await db.get("SELECT * FROM penalties WHERE id=?",result.lastID);
      }
    }
    await db.run(`UPDATE customer_reports SET status=?,admin_note=?,old_rating=?,new_rating=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?`,
      decision,admin_note,oldRating,finalRating,req.user.id,report.id);
    await db.run("INSERT INTO admin_actions(admin_id,action,target_type,target_id,details) VALUES(?,?,?,?,?)",
      req.user.id,`report_${decision}`,"report",report.id,`Rating: ${oldRating ?? "n/a"} -> ${finalRating ?? "n/a"}; penalty: ${penalty?.amount ?? 0}`);
    await db.exec("COMMIT");
  } catch(e) {
    await db.exec("ROLLBACK");
    return res.status(400).json({error:e.message});
  }
  res.json({message:"Report reviewed",decision,old_rating:oldRating,new_rating:finalRating,penalty});
});

app.patch("/api/admin/penalties/:id/status",auth,allow("admin"),async(req,res)=>{
  const {status}=req.body;
  if(!["paid","waived","unpaid"].includes(status)) return res.status(400).json({error:"Invalid penalty status"});
  const penalty=await db.get("SELECT * FROM penalties WHERE id=?",req.params.id);
  if(!penalty) return res.status(404).json({error:"Penalty not found"});
  await db.run("UPDATE penalties SET status=?,paid_at=? WHERE id=?",status,status==="paid"?new Date().toISOString():null,penalty.id);
  await db.run("INSERT INTO admin_actions(admin_id,action,target_type,target_id,details) VALUES(?,?,?,?,?)",
    req.user.id,`penalty_${status}`,"penalty",penalty.id,`Penalty status changed to ${status}`);
  res.json({message:"Penalty updated"});
});

app.delete("/api/admin/users/:id",auth,allow("admin"),async(req,res)=>{
  if(Number(req.params.id)===req.user.id) return res.status(400).json({error:"Admin cannot delete their own account"});
  const user=await db.get("SELECT id,role FROM users WHERE id=?",req.params.id);
  if(!user) return res.status(404).json({error:"User not found"});
  await db.run("DELETE FROM users WHERE id=?",user.id);
  res.json({message:"User deleted"});
});

const port=Number(process.env.PORT)||5000;
app.listen(port,()=>console.log(`FoodTrace API running at http://localhost:${port}`));
