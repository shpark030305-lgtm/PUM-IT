import os, time, secrets, hashlib
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from fastapi import FastAPI, HTTPException, Depends, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import (
    Column,
    Integer,
    String,
    Boolean,
    ForeignKey,
    create_engine,
    select,
    update,
    func,
    delete,
    event,
)
from sqlalchemy.orm import declarative_base, Session
from sqlalchemy.exc import IntegrityError
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

url = os.getenv("DATABASE_URL", "sqlite:///pum.db")
for scheme in ("postgres://", "postgresql://"):
    if url.startswith(scheme):
        url = url.replace(scheme, "postgresql+psycopg://", 1)
engine = create_engine(url, pool_pre_ping=True, hide_parameters=True)
if url.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def configure(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA busy_timeout=10000")


Base = declarative_base()


class Merchant(Base):
    __tablename__ = "merchants"
    id = Column(Integer, primary_key=True)
    login = Column(String(40), unique=True, nullable=False)
    password = Column(String, nullable=False)
    shop = Column(String(30), nullable=False)
    joined = Column(Boolean, default=False, nullable=False)


class Token(Base):
    __tablename__ = "sessions"
    digest = Column(String, primary_key=True)
    user = Column(ForeignKey("merchants.id"), nullable=False)
    expires = Column(Integer, nullable=False, index=True)


class Resource(Base):
    __tablename__ = "resources"
    id = Column(Integer, primary_key=True)
    owner = Column(ForeignKey("merchants.id"), index=True, nullable=False)
    title = Column(String(30), nullable=False)
    hours = Column(String(50), nullable=False)
    price = Column(Integer, nullable=False)
    category = Column(Integer, nullable=False)
    status = Column(String, default="draft", nullable=False, index=True)
    version = Column(Integer, default=1, nullable=False)


class Booking(Base):
    __tablename__ = "bookings"
    id = Column(Integer, primary_key=True)
    resource = Column(ForeignKey("resources.id"), nullable=False)
    buyer = Column(ForeignKey("merchants.id"), index=True, nullable=False)
    seller = Column(ForeignKey("merchants.id"), index=True, nullable=False)
    title = Column(String, nullable=False)
    hours = Column(String, nullable=False)
    amount = Column(Integer, nullable=False)
    status = Column(String, default="pending", nullable=False)
    share = Column(Integer, default=0, nullable=False)
    created = Column(Integer, default=lambda: int(time.time()), nullable=False)


@asynccontextmanager
async def lifespan(app):
    Base.metadata.create_all(engine)
    yield
    engine.dispose()


app = FastAPI(title="PUM-IT", lifespan=lifespan)
ph = PasswordHasher()


def database():
    with Session(engine, expire_on_commit=False) as db:
        yield db


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def require(ok, msg="이미 변경된 항목입니다. 새로고침해 주세요.", code=409):
    if not ok:
        raise HTTPException(code, msg)


@app.middleware("http")
async def headers(req: Request, next_handler):
    if req.method not in ("GET", "HEAD", "OPTIONS") and req.headers.get("x-pum") != "1":
        from fastapi.responses import JSONResponse

        return JSONResponse({"detail": "잘못된 요청입니다."}, 403)
    res = await next_handler(req)
    res.headers["X-Content-Type-Options"] = "nosniff"
    res.headers["X-Frame-Options"] = "DENY"
    if req.url.path.startswith("/api"):
        res.headers["Cache-Control"] = "no-store"
    return res


def current(req: Request, db: Session = Depends(database)):
    token = db.get(Token, digest(req.cookies.get("pum", "")))
    require(token and token.expires > time.time(), "로그인이 필요합니다.", 401)
    return db.get(Merchant, token.user)


class Credentials(BaseModel):
    login: str = Field(pattern=r"^[a-zA-Z0-9_]{4,40}$")
    password: str = Field(min_length=10, max_length=128)


class Signup(Credentials):
    shop: str = Field(min_length=1, max_length=30)


def sign(db, user, res):
    key = secrets.token_urlsafe(32)
    db.execute(delete(Token).where(Token.expires <= time.time()))
    db.add(Token(digest=digest(key), user=user.id, expires=int(time.time()) + 86400))
    db.commit()
    res.set_cookie(
        "pum",
        key,
        max_age=86400,
        httponly=True,
        secure=os.getenv("COOKIE_SECURE", "1") == "1",
        samesite="lax",
    )
    return {"id": user.id}


@app.post("/api/signup", status_code=201)
def signup(body: Signup, res: Response, db: Session = Depends(database)):
    require(body.shop.strip(), "상호를 입력해 주세요.", 422)
    user = Merchant(
        shop=body.shop.strip(),
        login=body.login.lower(),
        password=ph.hash(body.password),
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        raise HTTPException(409, "이미 사용 중인 아이디입니다.")
    return sign(db, user, res)


@app.post("/api/login")
def login(body: Credentials, res: Response, db: Session = Depends(database)):
    user = db.scalar(select(Merchant).where(Merchant.login == body.login.lower()))
    try:
        if user and ph.verify(user.password, body.password):
            return sign(db, user, res)
    except VerifyMismatchError:
        pass
    raise HTTPException(401, "아이디 또는 비밀번호를 확인해 주세요.")


@app.post("/api/logout")
def logout(req: Request, res: Response, db: Session = Depends(database)):
    db.execute(delete(Token).where(Token.digest == digest(req.cookies.get("pum", ""))))
    db.commit()
    res.delete_cookie("pum")
    return {}


@app.get("/healthz")
def health(db: Session = Depends(database)):
    return {"ok": db.scalar(select(1)) == 1}


@app.get("/api/state")
def state(me=Depends(current), db: Session = Depends(database)):
    rows = db.execute(
        select(Resource, Merchant.shop)
        .join(Merchant, Merchant.id == Resource.owner)
        .where(
            (Resource.status == "open")
            | ((Resource.owner == me.id) & (Resource.status != "removed"))
        )
        .order_by(Resource.id.desc())
    )
    items = [
        dict(
            id=r.id,
            shop=s,
            own=r.owner == me.id,
            t=r.title,
            a=r.hours,
            p=r.price,
            i=r.category,
            status=r.status,
            v=r.version,
        )
        for r, s in rows
    ]
    records = []
    for b in db.scalars(
        select(Booking)
        .where((Booking.seller == me.id) | (Booking.buyer == me.id))
        .order_by(Booking.id.desc())
    ):
        selling = b.seller == me.id
        partner = db.get(Merchant, b.buyer if selling else b.seller)
        records.append(
            dict(
                id=b.id,
                selling=selling,
                shop=partner.shop,
                title=b.title,
                hours=b.hours,
                total=b.amount,
                status=b.status,
                share=b.share,
                created=b.created,
            )
        )
    count, total = db.execute(
        select(func.count(), func.sum(Booking.share)).where(Booking.status == "done")
    ).one()
    return dict(
        name=me.shop,
        joined=me.joined,
        items=items,
        records=records,
        count=count,
        fund=total or 0,
        shops=db.scalar(select(func.count(Merchant.id))),
    )


@app.put("/api/group/{joined}")
def group(joined: bool, me=Depends(current), db: Session = Depends(database)):
    me.joined = joined
    db.commit()
    return {}


class Listing(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: str = Field(min_length=1, max_length=30)
    hours: str = Field(min_length=1, max_length=50)
    category: int = Field(ge=0, le=4)
    price: int = Field(ge=100, le=10000000)
    agreed: Literal[True]


@app.post("/api/resources", status_code=201)
def create(body: Listing, me=Depends(current), db: Session = Depends(database)):
    r = Resource(owner=me.id, **body.model_dump(exclude={"agreed"}))
    db.add(r)
    db.commit()
    return {"id": r.id}


def change(db, id, version, conditions, **fields):
    result = db.execute(
        update(Resource)
        .where(Resource.id == id, Resource.version == version, *conditions)
        .values(version=Resource.version + 1, **fields)
        .execution_options(synchronize_session=False)
    )
    require(result.rowcount == 1)


@app.put("/api/resources/{id}")
def edit(
    id: int,
    version: int,
    body: Listing,
    me=Depends(current),
    db: Session = Depends(database),
):
    change(
        db,
        id,
        version,
        [Resource.owner == me.id, Resource.status.in_(["draft", "open"])],
        status="draft",
        **body.model_dump(exclude={"agreed"})
    )
    db.commit()
    return {}


@app.post("/api/resources/{id}/{action}")
def manage(
    id: int,
    version: int,
    action: Literal["attest", "hide", "remove", "request"],
    me=Depends(current),
    db: Session = Depends(database),
):
    if action == "request":
        # Only one requester can claim the current published version.
        change(
            db,
            id,
            version,
            [Resource.owner != me.id, Resource.status == "open"],
            status="pending",
        )
        r = db.get(Resource, id)
        db.add(
            Booking(
                resource=id,
                seller=r.owner,
                buyer=me.id,
                title=r.title,
                hours=r.hours,
                amount=r.price,
            )
        )
    else:
        before, after = {
            "attest": (["draft"], "open"),
            "hide": (["open"], "draft"),
            "remove": (["draft", "open"], "removed"),
        }[action]
        change(
            db,
            id,
            version,
            [Resource.owner == me.id, Resource.status.in_(before)],
            status=after,
        )
    db.commit()
    return {}


@app.post("/api/bookings/{id}/{action}")
def transition(
    id: int,
    action: Literal["approve", "reject", "cancel", "complete"],
    me=Depends(current),
    db: Session = Depends(database),
):
    b = db.get(Booking, id)
    require(b and me.id in (b.seller, b.buyer), "거래를 찾을 수 없습니다.", 404)
    seller = me.id == b.seller
    allowed = {
        "approve": seller,
        "reject": seller,
        "cancel": not seller,
        "complete": not seller,
    }
    require(allowed[action], "해당 거래의 처리 권한이 없습니다.", 403)
    before = "approved" if action == "complete" else "pending"
    if action == "cancel" and b.status == "approved":
        before = "approved"
    after = {
        "approve": "approved",
        "reject": "rejected",
        "cancel": "cancelled",
        "complete": "done",
    }[action]
    share = (b.amount + 25) // 50 if after == "done" else 0
    result = db.execute(
        update(Booking)
        .where(Booking.id == id, Booking.status == before)
        .values(status=after, share=share)
        .execution_options(synchronize_session=False)
    )
    require(result.rowcount == 1)
    status = {
        "approved": "approved",
        "done": "draft",
        "cancelled": "open",
        "rejected": "open",
    }[after]
    result = db.execute(
        update(Resource)
        .where(Resource.id == b.resource, Resource.status == before)
        .values(status=status, version=Resource.version + 1)
    )
    require(result.rowcount == 1)
    db.commit()
    return {"status": after, "share": share}


app.mount("/", StaticFiles(directory=Path(__file__).parent / "static", html=True))
