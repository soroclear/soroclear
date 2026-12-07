#![no_std]

use soroban_sdk::{
    contract, contractimpl, contracttype, symbol_short, Address, Env, String,
};

// ---------------------------------------------------------------------------
// Storage keys
// ---------------------------------------------------------------------------

#[contracttype]
pub enum DataKey {
    Admin,
    Balance(Address),
    Allowance(Address, Address), // (from, spender)
    AllowanceExpiry(Address, Address),
}

// ---------------------------------------------------------------------------
// Contract
// ---------------------------------------------------------------------------

#[contract]
pub struct TestToken;

#[contractimpl]
impl TestToken {
    /// Initialize the token: set admin and mint initial supply to admin.
    pub fn initialize(env: Env, admin: Address, supply: i128) {
        admin.require_auth();

        // Store admin
        env.storage().instance().set(&DataKey::Admin, &admin);

        // Mint initial supply to admin
        env.storage()
            .persistent()
            .set(&DataKey::Balance(admin.clone()), &supply);
    }

    // --- SEP-41: Token Interface ---

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        from.require_auth();
        assert!(amount > 0, "amount must be positive");

        let from_balance = Self::balance(env.clone(), from.clone());
        assert!(from_balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from.clone()), &(from_balance - amount));

        let to_balance = Self::balance(env.clone(), to.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Balance(to.clone()), &(to_balance + amount));
    }

    pub fn transfer_from(
        env: Env,
        spender: Address,
        from: Address,
        to: Address,
        amount: i128,
    ) {
        spender.require_auth();
        assert!(amount > 0, "amount must be positive");

        // Check and consume allowance
        let allowance = Self::get_allowance(&env, &from, &spender);
        assert!(allowance >= amount, "insufficient allowance");
        Self::set_allowance(&env, &from, &spender, allowance - amount);

        // Transfer
        let from_balance = Self::balance(env.clone(), from.clone());
        assert!(from_balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from.clone()), &(from_balance - amount));

        let to_balance = Self::balance(env.clone(), to.clone());
        env.storage()
            .persistent()
            .set(&DataKey::Balance(to.clone()), &(to_balance + amount));
    }

    pub fn approve(
        env: Env,
        from: Address,
        spender: Address,
        amount: i128,
        expiration_ledger: u32,
    ) {
        from.require_auth();
        Self::set_allowance(&env, &from, &spender, amount);
        env.storage().persistent().set(
            &DataKey::AllowanceExpiry(from, spender),
            &expiration_ledger,
        );
    }

    pub fn burn(env: Env, from: Address, amount: i128) {
        from.require_auth();
        assert!(amount > 0, "amount must be positive");

        let balance = Self::balance(env.clone(), from.clone());
        assert!(balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from), &(balance - amount));
    }

    pub fn burn_from(env: Env, spender: Address, from: Address, amount: i128) {
        spender.require_auth();
        assert!(amount > 0, "amount must be positive");

        // Check and consume allowance
        let allowance = Self::get_allowance(&env, &from, &spender);
        assert!(allowance >= amount, "insufficient allowance");
        Self::set_allowance(&env, &from, &spender, allowance - amount);

        let balance = Self::balance(env.clone(), from.clone());
        assert!(balance >= amount, "insufficient balance");

        env.storage()
            .persistent()
            .set(&DataKey::Balance(from), &(balance - amount));
    }

    pub fn balance(env: Env, id: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Balance(id))
            .unwrap_or(0)
    }

    pub fn decimals(_env: Env) -> u32 {
        7
    }

    pub fn name(_env: Env) -> String {
        String::from_str(&_env, "Test Token")
    }

    pub fn symbol(_env: Env) -> String {
        String::from_str(&_env, "TEST")
    }

    // --- Internal helpers ---

    fn get_allowance(env: &Env, from: &Address, spender: &Address) -> i128 {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        let expiry_key = DataKey::AllowanceExpiry(from.clone(), spender.clone());

        let allowance: i128 = env.storage().persistent().get(&key).unwrap_or(0);

        // Check expiry
        if let Some(expiry) = env
            .storage()
            .persistent()
            .get::<_, u32>(&expiry_key)
        {
            if env.ledger().sequence() > expiry {
                return 0;
            }
        }

        allowance
    }

    fn set_allowance(env: &Env, from: &Address, spender: &Address, amount: i128) {
        let key = DataKey::Allowance(from.clone(), spender.clone());
        env.storage().persistent().set(&key, &amount);
    }
}
