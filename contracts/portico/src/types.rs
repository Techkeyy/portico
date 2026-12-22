use soroban_sdk::{contracterror, contractevent, contracttype, Address, BytesN};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    BadMessage = 1,
    NothingMinted = 2,
    BadAmount = 3,
    BadRecipient = 4,
    NoPayment = 5,
    NotWaiting = 6,
    NoRecipient = 7,
    TooEarly = 8,
    NothingDone = 9,
    BadPrice = 10,
    TillTooSmall = 11,
    TooLate = 12,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Origin {
    /// source domain, refund address on that chain
    Cctp(u32, BytesN<32>),
    Stellar(Address),
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Waiting,
    Delivered,
    Refunded,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub to: Option<Address>,
    /// what the recipient gets, after any charge
    pub amount: i128,
    pub charge: i128,
    pub max_charge: i128,
    pub origin: Origin,
    pub deadline: u64,
    pub status: Status,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Quote {
    pub need_xlm: i128,
    pub charge: i128,
    pub receive: i128,
    pub price: i128,
    pub price_time: u64,
    pub can_set_up: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Stats {
    pub float_xlm: i128,
    pub till: i128,
    pub tip: i128,
}

#[contracttype]
pub enum Key {
    Transmitter,
    Messenger,
    Usdc,
    Xlm,
    Oracle,
    Tip,
    Counter,
    Till,
    Payment(BytesN<32>),
}

#[contractevent]
pub struct Landed {
    #[topic]
    pub id: BytesN<32>,
    #[topic]
    pub recipient: Option<Address>,
    pub amount: i128,
}

#[contractevent]
pub struct SetUp {
    #[topic]
    pub id: BytesN<32>,
    #[topic]
    pub recipient: Address,
    pub need_xlm: i128,
    pub charge: i128,
}

#[contractevent]
pub struct Delivered {
    #[topic]
    pub id: BytesN<32>,
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub id: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
pub struct Refilled {
    #[topic]
    pub from: Address,
    pub xlm: i128,
    pub usdc: i128,
}
