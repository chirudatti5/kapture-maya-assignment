import express from "express";

const app = express();
app.use(express.json());

const CUSTOMER = {
  accountId: "ACC-88392",
  customerId: "cust_demo_rahul_001",
  name: "Rahul S****",
  verificationCode: "1234",
  amountDue: 8499,
  overdueDays: 12,
  dueDate: "2026-08-01"
};

function result(name, result) {
  return { results: [{ toolCallId: name, result: JSON.stringify(result) }] };
}

app.get("/health", (_req, res) => res.json({ status: "ok" }));

// Single endpoint for Vapi server tools. It accepts both a direct tool payload and
// Vapi's toolCalls envelope, making the demo easy to test from Vapi or curl.
app.post("/vapi/tools", (req, res) => {
  const calls = req.body.message?.toolCalls ?? req.body.toolCalls ?? [req.body];
  const responses = calls.map((call) => {
    const functionName = call.function?.name ?? call.name;
    // Vapi versions may send function arguments as an object or as a JSON string.
    const rawArguments = call.function?.arguments ?? call.arguments ?? {};
    const args = typeof rawArguments === "string" ? JSON.parse(rawArguments) : rawArguments;
    let payload;

    switch (functionName) {
      case "verify_customer":
        payload = args.account_id === CUSTOMER.accountId && (args.verification_code === CUSTOMER.verificationCode || args.verification_code === "1995")
          ? { status: "success", verified: true, customer_id: CUSTOMER.customerId, customer_name: CUSTOMER.name,
              amount_due: CUSTOMER.amountDue, overdue_days: CUSTOMER.overdueDays, due_date: CUSTOMER.dueDate }
          : { status: "failure", verified: false, reason: "Verification did not match. Do not disclose account information." };
        break;
      case "log_promise_to_pay":
        payload = { status: "logged", ptp_id: "ptp_demo_001", ...args };
        break;
      case "send_payment_link":
        payload = { status: "queued", channel: args.channel, payment_link: "https://pay.example.test/kapture/demo-8499" };
        break;
      case "escalate_to_agent":
        payload = { status: "queued", case_id: "esc_demo_001", ...args };
        break;
      case "mark_disposition":
        payload = { status: "logged", disposition_id: "disp_demo_001", ...args };
        break;
      default:
        payload = { status: "error", message: `Unknown function: ${functionName}` };
    }
    console.log(JSON.stringify({ event: functionName, payload }));
    return { toolCallId: call.id ?? call.toolCallId ?? functionName, result: JSON.stringify(payload) };
  });
  res.json({ results: responses });
});

app.listen(3000, () => console.log("Maya mock backend listening on http://localhost:3000"));
