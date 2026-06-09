from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
import backend.models as models
from backend.models import SessionLocal, init_db
import uvicorn
import datetime
import os
from apscheduler.schedulers.background import BackgroundScheduler
from passlib.context import CryptContext
pwd_context = CryptContext(schemes=["bcrypt", "pbkdf2_sha256"], deprecated="auto")
from jose import JWTError, jwt
from pydantic import BaseModel
from typing import Optional

SECRET_KEY = os.environ.get("SECRET_KEY", "leadguru-super-secret-jwt-key")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 days

IS_VERCEL = "VERCEL" in os.environ

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="login")

scheduler = BackgroundScheduler()


# Dependency
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def verify_password(plain_password, hashed_password):
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except Exception:
        return False


def get_password_hash(password):
    return pwd_context.hash(password)


def create_access_token(data: dict):
    to_encode = data.copy()
    expire = datetime.datetime.utcnow() + datetime.timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def get_current_user(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        email: str = payload.get("sub")
        if email is None:
            raise credentials_exception
    except JWTError:
        raise credentials_exception
    user = db.query(models.User).filter(models.User.email == email).first()
    if user is None:
        raise credentials_exception
    return user


# ── Scheduled jobs ─────────────────────────────────────────────────────────────

def send_scheduled_messages():
    db = SessionLocal()
    try:
        now = datetime.datetime.utcnow()
        msgs = db.query(models.ScheduledMessage).filter(
            models.ScheduledMessage.status == "PENDING",
            models.ScheduledMessage.scheduled_for <= now
        ).all()
        for msg in msgs:
            db.add(models.Message(direction="OUTBOUND", content=msg.content, lead_id=msg.lead_id))
            msg.status = "SENT"
        db.commit()
    finally:
        db.close()


def send_fee_reminders():
    db = SessionLocal()
    try:
        now = datetime.datetime.utcnow()
        three_days_out = now + datetime.timedelta(days=3)
        students = db.query(models.Student).filter(
            models.Student.fee_due_date != None,
            models.Student.fee_due_date >= now,
            models.Student.fee_due_date <= three_days_out
        ).all()
        for student in students:
            lead = db.query(models.Lead).filter(models.Lead.phone == student.phone).first()
            if lead:
                content = (
                    f"Hi {student.name}, your fee is due on "
                    f"{student.fee_due_date.strftime('%d %b %Y')}. "
                    "Please make your payment to continue your course. Thank you!"
                )
                db.add(models.Message(direction="OUTBOUND", content=content, lead_id=lead.id))
        db.commit()
    finally:
        db.close()


# ── Lifespan (replaces deprecated @app.on_event) ──────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    # startup
    try:
        init_db()
        db = SessionLocal()
        try:
            admin = db.query(models.User).filter(models.User.email == "admin@leadguru.com").first()
            if not admin:
                inst = models.Institute(name="Default Institute")
                db.add(inst)
                db.commit()
                db.refresh(inst)
                admin = models.User(
                    email="admin@leadguru.com",
                    hashed_password=get_password_hash("admin123"),
                    full_name="LeadGuru Admin",
                    is_active=True,
                    role="admin",
                    institute_id=inst.id,
                )
                db.add(admin)
                db.commit()
            elif not admin.institute_id:
                inst = models.Institute(name="Default Institute")
                db.add(inst)
                db.commit()
                db.refresh(inst)
                admin.institute_id = inst.id
                db.commit()
        finally:
            db.close()

        if not IS_VERCEL:
            scheduler.add_job(send_scheduled_messages, "interval", minutes=1)
            scheduler.add_job(send_fee_reminders, "interval", hours=24)
            scheduler.start()
    except Exception:
        import traceback
        print("Error during startup:")
        traceback.print_exc()

    yield  # app runs here

    # shutdown
    if not IS_VERCEL and scheduler.running:
        scheduler.shutdown()


app = FastAPI(title="LeadGuru API", lifespan=lifespan)

# CORS — tighten allow_origins in production if you like
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── Auth ───────────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    email: str
    password: str


@app.post("/login")
def login(request: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.email == request.email).first()
    if not user or not verify_password(request.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
        )
    access_token = create_access_token(data={"sub": user.email, "role": user.role})
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "institute_id": user.institute_id,
        "role": user.role,
    }


# ── Register ───────────────────────────────────────────────────────────────────

class InstituteRegister(BaseModel):
    institute_name: str
    email: str
    password: str
    admin_name: str


@app.post("/register")
def register_institute(request: InstituteRegister, db: Session = Depends(get_db)):
    existing_user = db.query(models.User).filter(models.User.email == request.email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered")

    new_institute = models.Institute(name=request.institute_name)
    db.add(new_institute)
    db.commit()
    db.refresh(new_institute)

    admin_user = models.User(
        email=request.email,
        hashed_password=get_password_hash(request.password),
        full_name=request.admin_name,
        role="admin",
        institute_id=new_institute.id,
    )
    db.add(admin_user)
    db.commit()

    return {"status": "success", "institute_id": new_institute.id}


# ── Users ──────────────────────────────────────────────────────────────────────

class UserCreate(BaseModel):
    email: str
    password: str
    full_name: str


@app.get("/users")
def get_users(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.User).filter(models.User.email != current_user.email).all()


@app.post("/users")
def create_user(request: UserCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Only admins can invite staff")
    existing = db.query(models.User).filter(models.User.email == request.email).first()
    if existing:
        raise HTTPException(status_code=400, detail="User already exists")
    new_user = models.User(
        email=request.email,
        hashed_password=get_password_hash(request.password),
        full_name=request.full_name,
        role="staff",
        institute_id=current_user.institute_id,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)
    return new_user


@app.delete("/users/{user_id}")
def delete_user(user_id: str, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Only admins can revoke access")
    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    db.delete(user)
    db.commit()
    return {"status": "success"}


# ── Dashboard ──────────────────────────────────────────────────────────────────

@app.get("/dashboard/stats")
def get_dashboard_stats(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    iid = current_user.institute_id
    return {
        "total_leads":       db.query(models.Lead).filter(models.Lead.institute_id == iid).count(),
        "interested":        db.query(models.Lead).filter(models.Lead.institute_id == iid, models.Lead.status == "INTERESTED").count(),
        "new_leads":         db.query(models.Lead).filter(models.Lead.institute_id == iid, models.Lead.status == "NEW").count(),
        "total_students":    db.query(models.Student).filter(models.Student.institute_id == iid).count(),
        "pending_followups": db.query(models.ScheduledMessage).filter(models.ScheduledMessage.institute_id == iid, models.ScheduledMessage.status == "PENDING").count(),
        "sent_messages":     db.query(models.ScheduledMessage).filter(models.ScheduledMessage.institute_id == iid, models.ScheduledMessage.status == "SENT").count(),
    }


@app.get("/dashboard/analytics")
def get_analytics(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    today = datetime.datetime.utcnow().date()
    dates = [(today - datetime.timedelta(days=i)).isoformat() for i in range(6, -1, -1)]
    leads_per_day = {d: 0 for d in dates}
    status_counts = {"NEW": 0, "INTERESTED": 0, "ENROLLED": 0, "LOST": 0}

    for lead in db.query(models.Lead).all():
        if lead.status in status_counts:
            status_counts[lead.status] += 1
        if lead.created_at:
            ld = lead.created_at.date().isoformat()
            if ld in leads_per_day:
                leads_per_day[ld] += 1

    return {
        "dates": list(leads_per_day.keys()),
        "leads_acquired": list(leads_per_day.values()),
        "status_distribution": status_counts,
    }


# ── Leads ──────────────────────────────────────────────────────────────────────

class LeadCreate(BaseModel):
    phone: str
    name: Optional[str] = None
    course_class: Optional[str] = None
    course: Optional[str] = None


@app.post("/leads")
def create_lead(lead: LeadCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    new_lead = models.Lead(**lead.model_dump(), institute_id=current_user.institute_id)
    db.add(new_lead)
    db.commit()
    db.refresh(new_lead)
    return new_lead


@app.get("/leads")
def read_leads(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.Lead).filter(models.Lead.institute_id == current_user.institute_id).all()


@app.patch("/leads/{lead_id}/status")
def update_lead_status(lead_id: str, data: dict, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    lead = db.query(models.Lead).filter(models.Lead.id == lead_id, models.Lead.institute_id == current_user.institute_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found or unauthorized")
    lead.status = data.get("status", lead.status)
    db.commit()
    return {"status": "updated", "lead_id": lead_id, "new_status": lead.status}


# ── Lead messages ──────────────────────────────────────────────────────────────

class MessageCreate(BaseModel):
    direction: str
    content: str


@app.post("/leads/{lead_id}/messages")
def create_lead_message(lead_id: str, msg: MessageCreate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    lead = db.query(models.Lead).filter(models.Lead.id == lead_id, models.Lead.institute_id == current_user.institute_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found or unauthorized")
    new_msg = models.Message(**msg.model_dump(), lead_id=lead_id, institute_id=current_user.institute_id)
    db.add(new_msg)
    db.commit()
    db.refresh(new_msg)
    return new_msg


@app.get("/leads/{lead_id}/messages")
def get_lead_messages(lead_id: str, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    lead = db.query(models.Lead).filter(models.Lead.id == lead_id, models.Lead.institute_id == current_user.institute_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found or unauthorized")
    return (
        db.query(models.Message)
        .filter(models.Message.lead_id == lead_id, models.Message.institute_id == current_user.institute_id)
        .order_by(models.Message.created_at.asc())
        .all()
    )


# ── Sequences ──────────────────────────────────────────────────────────────────

@app.get("/sequences")
def get_sequences(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.FollowUpSequence).filter(models.FollowUpSequence.institute_id == current_user.institute_id).all()


@app.post("/sequences")
def create_sequence(data: dict, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    seq = models.FollowUpSequence(name=data.get("name"), active=True, institute_id=current_user.institute_id)
    db.add(seq)
    db.commit()
    db.refresh(seq)
    return seq


@app.get("/sequences/{seq_id}/steps")
def get_sequence_steps(seq_id: str, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    seq = db.query(models.FollowUpSequence).filter(models.FollowUpSequence.id == seq_id, models.FollowUpSequence.institute_id == current_user.institute_id).first()
    if not seq:
        raise HTTPException(status_code=404, detail="Sequence not found or unauthorized")
    return db.query(models.FollowUpStep).filter(models.FollowUpStep.sequence_id == seq_id, models.FollowUpStep.institute_id == current_user.institute_id).order_by(models.FollowUpStep.delay_days.asc()).all()


@app.post("/sequences/{seq_id}/steps")
def create_sequence_step(seq_id: str, data: dict, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    seq = db.query(models.FollowUpSequence).filter(models.FollowUpSequence.id == seq_id, models.FollowUpSequence.institute_id == current_user.institute_id).first()
    if not seq:
        raise HTTPException(status_code=404, detail="Sequence not found or unauthorized")
    step = models.FollowUpStep(
        sequence_id=seq_id,
        delay_days=data.get("delay_days"),
        message_body=data.get("message_body"),
        institute_id=current_user.institute_id,
    )
    db.add(step)
    db.commit()
    db.refresh(step)
    return step


# ── Students ───────────────────────────────────────────────────────────────────

@app.get("/students")
def get_students(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    return db.query(models.Student).filter(models.Student.institute_id == current_user.institute_id).all()


@app.post("/students")
def create_student(data: dict, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    student = models.Student(
        name=data.get("name"),
        phone=data.get("phone"),
        fee_due_date=None,
        institute_id=current_user.institute_id,
    )
    db.add(student)
    db.commit()
    db.refresh(student)
    return student


@app.patch("/students/{student_id}/fee-due")
def set_fee_due_date(student_id: str, data: dict, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    student = db.query(models.Student).filter(models.Student.id == student_id, models.Student.institute_id == current_user.institute_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    due_str = data.get("fee_due_date")
    student.fee_due_date = datetime.datetime.fromisoformat(due_str) if due_str else None
    db.commit()
    return {"status": "updated", "student_id": student_id, "fee_due_date": student.fee_due_date}


# ── Settings ───────────────────────────────────────────────────────────────────

@app.get("/settings")
def get_settings(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    settings = db.query(models.Settings).filter(models.Settings.institute_id == current_user.institute_id).first()
    if not settings:
        settings = models.Settings(institute_id=current_user.institute_id)
        db.add(settings)
        db.commit()
        db.refresh(settings)
    return settings


@app.post("/settings")
def update_settings(data: dict, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    settings = db.query(models.Settings).filter(models.Settings.institute_id == current_user.institute_id).first()
    if not settings:
        settings = models.Settings(institute_id=current_user.institute_id)
        db.add(settings)
    settings.institute_name = data.get("institute_name", settings.institute_name)
    settings.wa_api_token   = data.get("wa_api_token",   settings.wa_api_token)
    settings.default_course = data.get("default_course", settings.default_course)
    db.commit()
    return {"status": "success", "settings": settings}


# ── Webhook ────────────────────────────────────────────────────────────────────

@app.post("/webhook/whatsapp")
async def whatsapp_webhook(data: dict, db: Session = Depends(get_db)):
    phone = data.get("From")
    body  = data.get("Body", "").strip()

    lead = db.query(models.Lead).filter(models.Lead.phone == phone).first()
    if not lead:
        lead = models.Lead(phone=phone, status="NEW", session_state="START")
        db.add(lead)
        db.flush()

    db.add(models.Message(direction="INBOUND", content=body, lead_id=lead.id))

    reply = ""
    if lead.session_state == "START":
        reply = "Welcome to LeadGuru! What is your full name?"
        lead.session_state = "ASKED_NAME"
    elif lead.session_state == "ASKED_NAME":
        lead.name = body
        reply = f"Nice to meet you, {body}! Which class are you in? (e.g., 10th, 12th, Graduate)"
        lead.session_state = "ASKED_CLASS"
    elif lead.session_state == "ASKED_CLASS":
        lead.course_class = body
        reply = "Got it. Which course are you interested in? (e.g., JEE, NEET, Boards)"
        lead.session_state = "ASKED_COURSE"
    elif lead.session_state == "ASKED_COURSE":
        lead.course = body
        reply = "Thank you! Our counselor will contact you shortly. We've also scheduled a demo class reminder for you."
        lead.session_state = "COMPLETED"
        lead.status = "INTERESTED"

        default_seq = db.query(models.FollowUpSequence).filter(models.FollowUpSequence.name == "Default").first()
        if default_seq:
            for step in db.query(models.FollowUpStep).filter(models.FollowUpStep.sequence_id == default_seq.id).all():
                db.add(models.ScheduledMessage(
                    lead_id=lead.id,
                    scheduled_for=datetime.datetime.utcnow() + datetime.timedelta(days=step.delay_days),
                    content=step.message_body.replace("{name}", lead.name or "there"),
                ))
        else:
            db.add(models.ScheduledMessage(
                lead_id=lead.id,
                scheduled_for=datetime.datetime.utcnow() + datetime.timedelta(minutes=1),
                content=f"Hi {lead.name}, checking in to see if you have any questions about the {lead.course} course!",
            ))
    else:
        reply = "Thanks for your message! How can we assist you further?"

    db.add(models.Message(direction="OUTBOUND", content=reply, lead_id=lead.id))
    db.commit()
    return {"status": "success", "reply": reply, "state": lead.session_state}


# ── Broadcast ──────────────────────────────────────────────────────────────────

@app.post("/broadcast")
async def broadcast_message(data: dict, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    content = data.get("content")
    leads = db.query(models.Lead).filter(models.Lead.institute_id == current_user.institute_id).all()
    for lead in leads:
        db.add(models.Message(direction="OUTBOUND", content=content, lead_id=lead.id, institute_id=current_user.institute_id))
    db.commit()
    return {"status": "success", "recipients": len(leads)}


# ── Sync (mock) ────────────────────────────────────────────────────────────────

@app.post("/sync")
def sync_whatsapp(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    import random

    settings = db.query(models.Settings).filter(models.Settings.institute_id == current_user.institute_id).first()
    if not settings or not settings.wa_api_token or not settings.wa_api_token.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="WhatsApp API Token is not configured. Please set it in Settings first.",
        )

    name         = random.choice(["Amit Sharma", "Priya Patel", "Rohan Das", "Sneha Kapoor", "Vikram Singh", "Anjali Mehta"])
    course       = random.choice(["JEE Advanced Coaching", "NEET Crash Course", "12th Boards prep", "JEE Main test series"])
    message_body = random.choice([
        "Hi, I want to know details about the course fees.",
        "Hello, is there a new batch starting next week?",
        "Hi LeadGuru, do you offer online classes for JEE?",
        "Please call me regarding admission process.",
    ])
    phone = f"+9198765{random.randint(10000, 99999)}"

    if db.query(models.Lead).filter(models.Lead.phone == phone).first():
        return {"status": "success", "new_leads": 0, "message": "All chats already up to date."}

    new_lead = models.Lead(phone=phone, name=name, course=course, status="NEW", institute_id=current_user.institute_id, session_state="COMPLETED")
    db.add(new_lead)
    db.flush()

    db.add(models.Message(direction="INBOUND",  content=message_body, lead_id=new_lead.id, institute_id=current_user.institute_id))
    db.add(models.Message(direction="OUTBOUND", content=f"Hi {name}, thanks for reaching out! We received your query about {course}. A counselor will contact you shortly.", lead_id=new_lead.id, institute_id=current_user.institute_id))
    db.commit()

    return {"status": "success", "new_leads": 1, "name": name, "message": f"Successfully synced 1 new lead: {name}"}


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
