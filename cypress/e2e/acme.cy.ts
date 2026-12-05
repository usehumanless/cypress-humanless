// Signs up to the sandbox's "Acme" demo app with a disposable inbox, then turns on authenticator 2FA.
// For your own apps, or apps you have permission to test.
describe("Acme sign-up", () => {
  it("verifies the email code, then enrolls 2FA", () => {
    cy.humanlessInbox().then((inbox) => {
      cy.visit("/demo/acme");
      cy.get("#email").type(inbox.email);
      cy.contains("button", "Send verification code").click();

      cy.humanlessCode(inbox).then((code) => cy.get("#code").type(code));
      cy.contains("button", "Verify email").click();
      cy.contains("Email verified.");

      cy.get("#setup-key")
        .invoke("text")
        .then((setupKey) => cy.humanlessTotp(inbox, { secret: setupKey.trim() }))
        .then((code) => cy.get("#totp").type(code));
      cy.contains("button", "Turn on 2FA").click();
      cy.contains("You’re all set");
    });
  });

  it("reads a code from the inbox's own TOTP secret", () => {
    cy.humanlessInbox({ channels: ["email", "totp"] }).then((inbox) => {
      expect(inbox.totpSecret).to.be.a("string");
      cy.humanlessTotp(inbox).should("match", /^\d{6}$/);
    });
  });
});
