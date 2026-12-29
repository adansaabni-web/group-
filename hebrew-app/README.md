# FridgeWise בעברית

גרסה עברית של FridgeWise עם קוד משתמש וסיסמה, ועם מסד נתונים משותף ב-Neon. לכל אחד יש מקרר פרטי משלו.
התיקייה הזו עומדת בפני עצמה ולא משנה את האפליקציה שבתיקייה הראשית.

| סביבה | כתובת |
|---|---|
| Production | https://frontend-production-02baa546.up.railway.app |
| DEV (לניסיונות) | https://frontend-dev-1d278ee0.up.railway.app |

## איך נכנסים

1. פותחים את הכתובת ולוחצים על "משתמש חדש? יצירת משתמש".
2. בוחרים קוד משתמש (3 תווים לפחות) וסיסמה (8 תווים לפחות).
3. שומרים את קוד השחזור. רק איתו אפשר להחליף סיסמה ששכחתם.

כל אחת יוצרת משתמש משלה. לא כותבים סיסמאות במאגר: הוא ציבורי. משתמש שנוצר ב-DEV לא קיים ב-Production.

## מבנה

- `fridgewise.html`: האפליקציה עצמה (HTML, CSS ו-JavaScript).
- `frontend/`: מגיש את הדף ומעביר את `/api` ל-Backend.
- `backend/`: כניסה, שמירה וגישה למסד הנתונים. הטבלאות מוגדרות ב-`schema.sql`.

אחרי שינוי ב-`fridgewise.html` או ב-`frontend/client.js` מריצים `node frontend/build.mjs`. הקבצים `frontend/public/index.html` ו-`backend/src/page.mjs` נוצרים ממנו, ולא עורכים אותם ידנית.

## הרצה (Node 24 ומעלה)

- Backend: ‏`npm install` ואז `npm start`, עם המשתנים `DATABASE_URL` ו-`PORT`.
- Frontend: ‏`npm start`, עם `BACKEND_URL` (הכתובת של ה-Backend) ו-`PORT`.
- יצירת הטבלאות: `npm run migrate` בתיקיית `backend`, עם `DATABASE_URL`.

כתובת מסד הנתונים נשמרת רק במשתני הסביבה, אף פעם לא בקוד.
