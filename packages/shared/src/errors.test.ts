import { describe, expect, it } from "vitest";
import { AppError, ErrorCode } from "./errors.js";

describe("AppError", () => {
  it("maps codes to the correct HTTP status", () => {
    expect(new AppError(ErrorCode.UNAUTHENTICATED, "no").httpStatus).toBe(401);
    expect(new AppError(ErrorCode.VALIDATION_FAILED, "bad").httpStatus).toBe(422);
    expect(new AppError(ErrorCode.ALREADY_EXISTS, "dup").httpStatus).toBe(409);
  });

  it("produces the canonical error envelope", () => {
    const env = new AppError(ErrorCode.PROJECT_NOT_FOUND, "missing").toEnvelope("req_1");
    expect(env).toEqual({
      error: { code: "PROJECT_NOT_FOUND", message: "missing", details: undefined, requestId: "req_1" },
    });
  });
});
