// Packages__
const express = require("express");
const app = express();
const cors = require("cors");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const fileUpload = require("express-fileupload");
require("dotenv").config();
const port = process.env.PORT || 8000;
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");

// Database connection__
const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.g4yea9q.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

// Middleware__
app.use(
  cors({
    origin: [
      "http://localhost:5173",
      "https://study-group-cb18a.web.app",
      "https://study-group-cb18a.firebaseapp.com",
    ],
    credentials: true,
  })
);

app.use(express.json());
app.use(cookieParser());
app.use(fileUpload());

// Custom middleware to verify JWT token from cookies__
const verifyToken = async (req, res, next) => {
  try {
    const token = req.cookies?.sg_token;

    if (!token) {
      return res
        .status(401)
        .send({ message: "Unauthorize access, token is not found" });
    }

    jwt.verify(token, process.env.JWT_SECRET_ACCESS_TOKEN, (err, decoded) => {
      if (err) {
        return res
          .status(401)
          .send({ message: "Unauthorize access, token is not valid" });
      }

      req.decoded = decoded;
      next();
    });
  } catch (error) {
    res
      .status(500)
      .send({ message: "Internal server error in verifyToken middleware" });
  }
};

// Create a MongoClient with a MongoClientOptions object to set the Stable API version__
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

// Cookie option object__
const cookieOption = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production" ? true : false,
  sameSite: process.env.NODE_ENV === "production" ? "none" : "strict",
};

async function run() {
  try {
    // Connect the client to the server	(optional starting in v4.7)
    // await client.connect();
    // Send a ping to confirm a successful connection

    // DB Work Space ST__

    // DB Collection__
    const assignmentsCollection = client
      .db("studyGroup")
      .collection("assignments");
    const submittedAssignmentCollection = client
      .db("studyGroup")
      .collection("submittedAssignment");

    // JSONWEBTOKEN J.W.T__
    app.post("/jwt", async (req, res) => {
      try {
        const email = req.body;

        const isValidEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.email);
        if (!isValidEmail) {
          return res.status(400).send({ error: "Invalid email format" });
        }

        const token = jwt.sign(email, process.env.JWT_SECRET_ACCESS_TOKEN, {
          expiresIn: "1h",
        });

        res
          .cookie("sg_token", token, cookieOption)
          .send({ message: "Access token set successfully" });
      } catch (error) {
        console.error("JWT Error:", error.message);
        res.status(500).send({ error: "Internal server error" });
      }
    });

    // Receive assignment data and store it in the database__
    app.post("/new-assignment", verifyToken, async (req, res) => {
      try {
        const assignmentData = req.body;
        const result = await assignmentsCollection.insertOne(assignmentData);
        res.status(201).json(result);
      } catch (error) {
        console.error("Error inserting assignment:", error);
        res.status(500).send({
          message: "Failed to create assignment",
          error: error.message,
        });
      }
    });

    // Get assignment data based on filters__
    app.get("/get-assignment", async (req, res) => {
      try {
        const { subject, level, recent, userEmail } = req.query;
        const filter = {};

        // Handle subject__
        if (subject && subject !== "All") {
          filter.subject = subject;
        }

        // Handle level__
        if (level && level !== "Filter off") {
          filter.level = level;
        }

        // Handle own assignment__
        if (recent === "My Assignment") {
          filter["createdBy.email"] = userEmail;
        }

        // Handle new assignments__
        if (recent === "New Assignments" && recent !== "Filter off") {
          const todayDate = new Date().toLocaleDateString("en-GB");
          filter.createdTime = todayDate.replace(/\//g, "-");
        }

        // Handle old assignments__
        else if (recent === "Old Assignments" && recent !== "Filter off") {
          const todayDate = new Date()
            .toLocaleDateString("en-GB")
            .replace(/\//g, "-");
          filter.createdTime = { $lt: todayDate };
        }

        const result = await assignmentsCollection.find(filter).toArray();
        res.status(200).json(result);
      } catch (error) {
        console.error("Error fetching assignments:", error);
        res.status(500).json({
          message: "Something went wrong while fetching assignments.",
        });
      }
    });

    // Get a specific assignment by ID__
    app.get("/assignment-details/:id", verifyToken, async (req, res) => {
      try {
        console.log(req.decoded, "line-161");

        const id = req.params.id;

        if (!ObjectId.isValid(id)) {
          return res
            .status(400)
            .json({ error: "Invalid assignment ID format." });
        }

        const query = { _id: new ObjectId(id) };
        const result = await assignmentsCollection.findOne(query);

        res.status(200).json(result);
      } catch (error) {
        console.error("Error fetching assignment:", error);
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    // Update totalSubmit field of a specific assignment by ID__
    app.patch("/assignment-data-update/:id", verifyToken, async (req, res) => {
      try {
        const id = req.params.id;

        if (!ObjectId.isValid(id)) {
          return res
            .status(400)
            .json({ error: "Invalid assignment ID format." });
        }

        const query = { _id: new ObjectId(id) };
        const { totalSubmit } = req.body;
        const updatedDoc = {
          $set: { totalSubmit: totalSubmit },
        };

        const result = await assignmentsCollection.updateOne(query, updatedDoc);
        res.status(200).send(result);
      } catch (error) {
        console.error("Update failed:", error);
        res.status(500).send({ message: "Server Error", error: error.message });
      }
    });

    // Receive submitted assignment data__
    app.post("/submitted-assignment-data", verifyToken, async (req, res) => {
      try {
        const { name, subject, mark, questionNumber, userEmail, creatorEmail } =
          req.body;
        const file = req.files.assignmentFile;
        const assignmentMark = Number(mark);

        const submittedData = {
          name,
          subject,
          assignmentMark,
          questionNumber,
          status: "Pending",
          file: {
            name: file.name,
            data: file.data,
            mimetype: file.mimetype,
            size: file.size,
          },
          userEmail,
          creatorEmail,
          createdAt: new Date().toLocaleDateString("en-GB").replace(/\//g, "-"),
        };

        const result = await submittedAssignmentCollection.insertOne(
          submittedData
        );
        res.status(200).send(result);
      } catch (error) {
        console.error("Error submitting assignment:", error);
        res.status(500).send({
          message: "Failed to submit assignment",
          error: error.message,
        });
      }
    });

    // Get submitted assignments for the authenticated user__
    app.get("/my-submitted-assignment", verifyToken, async (req, res) => {
      try {
        const userEmail = req.query.userEmail;

        if (req.decoded.email !== userEmail) {
          return res.status(403).send({ message: "Forbidden access" });
        }
        // console.log("Email match", req.decoded.email, userEmail);

        const query = { userEmail: userEmail };
        const result = await submittedAssignmentCollection
          .find(query)
          .toArray();
        res.status(200).json(result);
      } catch (error) {
        console.error("Error fetching submitted assignments:", error);
        res.status(500).json({ message: "Server error", error: error.message });
      }
    });

    // Verify if user already submitted assignment for a topic__
    app.get("/check-submitted-assignment", verifyToken, async (req, res) => {
      try {
        const { userEmail, topicName } = req.query;

        if (req.decoded.email !== userEmail) {
          return res.status(403).send({ message: "Forbidden access" });
        }
        // console.log("Email match", req.decoded.email, userEmail);

        const query = { userEmail, name: topicName };
        const result = await submittedAssignmentCollection.findOne(query);

        if (result) {
          res
            .status(200)
            .json({ exists: true, message: "Assignment already submitted" });
        } else {
          res.status(200).json({
            exists: false,
            message: "No assignment found for this topic and email",
          });
        }
      } catch (error) {
        res.status(500).json({ message: "Server error", error: error.message });
      }
    });

    // Get submitted assignments for the creator (pending review)__
    app.get("/pending-assignment", verifyToken, async (req, res) => {
      try {
        const creatorEmail = req.query.userEmail;

        if (req.decoded.email !== creatorEmail) {
          return res.status(403).send({ message: "Forbidden access" });
        }

        const query = { creatorEmail, status: "Pending" };
        const result = await submittedAssignmentCollection
          .find(query)
          .toArray();
        res.status(200).json(result);
      } catch (error) {
        console.error("Error fetching pending assignments:", error);
        res.status(500).json({ message: "Server error", error: error.message });
      }
    });

    // Update mark and status to Completed for a submitted assignment by ID__
    app.patch("/assignment-mark/:id", verifyToken, async (req, res) => {
      try {
        const id = req.params.id;

        if (!ObjectId.isValid(id)) {
          return res
            .status(400)
            .json({ error: "Invalid assignment ID format." });
        }

        const query = { _id: new ObjectId(id) };
        const mark = req.body;
        const updatedDoc = {
          $set: {
            mark,
            status: "Completed",
          },
        };

        const result = await submittedAssignmentCollection.updateOne(
          query,
          updatedDoc
        );
        res.send(result);
      } catch (error) {
        console.error("Error updating assignment mark:", error);
        res.status(500).send({ message: "Failed to update assignment mark" });
      }
    });

    // Delete assignment__
    app.delete("/delete-assignment/:id", verifyToken, async (req, res) => {
      try {
        const id = req.params.id;

        if (!ObjectId.isValid(id)) {
          return res
            .status(400)
            .json({ error: "Invalid assignment ID format." });
        }

        const query = { _id: new ObjectId(id) };
        const result = await assignmentsCollection.deleteOne(query);

        if (result.deletedCount === 0) {
          return res.status(404).send({ message: "Assignment not found." });
        }

        res.status(200).send(result);
      } catch (error) {
        console.error("Error deleting assignment:", error.message);
        res.status(500).send({ message: "Internal server error." });
      }
    });

    // DB Work Space END__

    await client.db("admin").command({ ping: 1 });
    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // Ensures that the client will close when you finish/error
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  const result = "Study Group server is running";
  res.send(result);
});

app.listen(port, () => {
  console.log(`Server is running... on ${port} PORT`);
});
