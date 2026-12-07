#![no_std]

use soroban_sdk::{contract, contractimpl, contractclient, Address, Env};

// ---------------------------------------------------------------------------
// Token client trait (matches the SEP-41 transfer signature)
// ---------------------------------------------------------------------------

#[contractclient(name = "TokenClient")]
pub trait TokenInterface {
    fn transfer(env: Env, from: Address, to: Address, amount: i128);
}

// ---------------------------------------------------------------------------
// Swap contract
// ---------------------------------------------------------------------------

#[contract]
pub struct TestSwap;

#[contractimpl]
impl TestSwap {
    /// Execute a simple swap: user sends amount_a of token_a and receives
    /// amount_b of token_b.
    ///
    /// This produces a nested auth tree:
    ///   swap (depth 0)
    ///     ├── token_a.transfer(user → self, amount_a)  (depth 1)
    ///     └── token_b.transfer(self → user, amount_b)  (depth 1)
    pub fn swap(
        env: Env,
        user: Address,
        token_a: Address,
        token_b: Address,
        amount_a: i128,
        amount_b: i128,
    ) {
        user.require_auth();

        let contract_addr = env.current_contract_address();

        // User sends token_a to this contract
        let client_a = TokenClient::new(&env, &token_a);
        client_a.transfer(&user, &contract_addr, &amount_a);

        // This contract sends token_b to user
        let client_b = TokenClient::new(&env, &token_b);
        client_b.transfer(&contract_addr, &user, &amount_b);
    }
}
