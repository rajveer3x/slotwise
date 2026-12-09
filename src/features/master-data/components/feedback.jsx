"use client";
import { createContext, useContext, useState } from "react";
const FeedbackContext = createContext(() => {});
export function MasterFeedback({ children }) {
  const [result, setResult] = useState();
  return (
    <FeedbackContext.Provider value={setResult}>
      <p role="status" className={`my-4 text-sm ${result?.ok ? "text-success" : "text-danger"}`}>
        {result?.message}
      </p>
      {children}
    </FeedbackContext.Provider>
  );
}
export function useMasterFeedback() {
  return useContext(FeedbackContext);
}
