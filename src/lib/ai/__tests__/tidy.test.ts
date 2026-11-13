import { describe, expect, it } from "vitest";
import { tidy } from "../tidy";

describe("tidying model replies", () => {
  it("drops a greeting the model wasn't supposed to add", () => {
    expect(tidy("Hey! Looks like you spent $1,598 so far.")).toBe("Looks like you spent $1,598 so far.");
    expect(tidy("hey, you've got $38 left this week")).toBe("you've got $38 left this week");
    expect(tidy("Hi there - your plan says $1,179 per paycheque.")).toBe("Your plan says $1,179 per paycheque.");
  });

  it("leaves everything else alone", () => {
    expect(tidy("  You're on track.  ")).toBe("You're on track.");
    expect(tidy("heyday spending is over")).toBe("heyday spending is over");
  });
});
